"""Classificação de um áudio de auditoria: qual item foi avaliado e com qual status.

Cada áudio trata de UM item do questionário. Dois modos:
  - pergunta informada (o app já sabe o item): a IA só decide o status -> prompt curto, mais preciso;
  - pergunta não informada: a IA identifica o item na lista completa e decide o status.

Dois backends com o MESMO prompt e o MESMO JSON Schema:
  - claude: API Anthropic (Haiku 5.5 por padrão), saída estruturada
  - ollama: LLM local (Qwen3 8B por padrão), `format` = JSON Schema
"""
import json
import os
import time
from dataclasses import dataclass, field

import anthropic
import requests

from . import config
from .perguntas import STATUS, descrever_item, opcoes_permitidas, por_id

LIMIAR_CONFIANCA = 0.6
SEM_ITEM = "nenhuma"

REGRAS = """Você apoia auditorias de segurança alimentar em cozinhas de hotéis (Boas Práticas de Fabricação).
Um auditor grava um áudio curto em português do Brasil descrevendo o que observou sobre UM item do
questionário. A transcrição é automática e pode ter erros de reconhecimento; interprete com bom senso.

Classifique o item com um destes status:
- conforme: a situação observada está adequada / atende ao requisito.
- parcial: atende em parte; falhas pontuais ou leves (só use se o item permitir "parcial").
- nao_conforme: não atende; falha grave, generalizada ou ausência do que é exigido.
- nao_se_aplica: o auditor diz explicitamente que o item não existe ou não se aplica ao local
  (ex.: "aqui não tem fritura", "não usam poço"). Não use só porque faltou informação.

Regras importantes:
- "Conforme" significa SITUAÇÃO ADEQUADA, mesmo quando a pergunta está escrita na negativa ou
  ao contrário ("Ausência de pragas?", "Não há risco...?", "Alimentos em contato com o piso?").
  Ex.: "achei caixas no chão" no item de alimentos em contato com o piso = nao_conforme.
- Respeite as opções permitidas do item. Se o item não tem "parcial" e há qualquer falha, use nao_conforme.
- Se o auditor se corrigir no meio do áudio, vale a última afirmação.
- comentario: texto para o campo "Comentário" do relatório, na voz do relatório (sem "o auditor disse"):
  objetivo, 1 a 2 frases, descrevendo o que foi observado e onde, se informado. Ex.: "Três caixas de frango
  congelado armazenadas diretamente no piso da câmara fria de carnes." Não invente fatos.
- evidencia: o trecho literal da transcrição que sustenta a classificação.
- confianca: de 0 a 1. Use valores baixos se o áudio for vago, ambíguo ou não deixar claro o status."""


def _schema(ids_itens: list[str] | None, status_permitidos: list[str]) -> dict:
    props: dict = {}
    obrigatorios: list[str] = []
    if ids_itens is not None:
        props["pergunta_id"] = {"type": "string", "enum": [*ids_itens, SEM_ITEM]}
        obrigatorios.append("pergunta_id")
    props.update({
        "status": {"type": "string", "enum": status_permitidos},
        "comentario": {"type": "string"},
        "evidencia": {"type": "string"},
        "confianca": {"type": "number"},
    })
    obrigatorios += ["status", "comentario", "evidencia", "confianca"]
    return {"type": "object", "properties": props, "required": obrigatorios, "additionalProperties": False}


def _montar(perguntas: list[dict], transcricao: str, pergunta_id: str | None):
    """Retorna (system, user, schema). O system é estável por modo (bom para cache de prompt)."""
    trans = f'TRANSCRIÇÃO DO ÁUDIO:\n"""\n{transcricao}\n"""'
    if pergunta_id:
        p = por_id(perguntas)[pergunta_id]
        user = f"ITEM AVALIADO NESTE ÁUDIO:\n{descrever_item(p)}\n\n{trans}"
        return REGRAS, user, _schema(None, opcoes_permitidas(p))

    lista = "\n".join(descrever_item(p) for p in perguntas)
    system = (
        f"{REGRAS}\n\nO item NÃO foi informado: identifique na lista abaixo qual item o áudio avalia "
        f"(pergunta_id). Se o áudio não tratar de nenhum item, use pergunta_id \"{SEM_ITEM}\".\n\n"
        f"QUESTIONÁRIO:\n{lista}"
    )
    return system, trans, _schema([p["id"] for p in perguntas], STATUS)


@dataclass
class Classificacao:
    item: dict  # pergunta_id, status, comentario, evidencia, confianca, revisar, motivos_revisao, pontos
    segundos: float
    tokens_entrada: int = 0
    tokens_saida: int = 0
    custo_usd: float = 0.0
    extras: dict = field(default_factory=dict)


class ErroClassificacao(Exception):
    pass


def _validar(perguntas: list[dict], dados: dict, pergunta_id: str | None) -> dict:
    """Aplica as regras do questionário e marca o que precisa de revisão humana."""
    item = {
        "pergunta_id": pergunta_id or dados.get("pergunta_id"),
        "status": dados.get("status"),
        "comentario": dados.get("comentario", ""),
        "evidencia": dados.get("evidencia", ""),
        "confianca": dados.get("confianca", 0),
        "revisar": False,
        "motivos_revisao": [],
        "pontos": None,
    }
    mapa = por_id(perguntas)
    p = mapa.get(item["pergunta_id"])
    if p is None:
        item["pergunta_id"] = None
        item["revisar"] = True
        item["motivos_revisao"].append("áudio não corresponde a nenhum item do questionário")
        return item
    if item["status"] not in opcoes_permitidas(p):
        item["revisar"] = True
        item["motivos_revisao"].append(f"status '{item['status']}' não é permitido para o item {p['id']}")
    elif item["status"] != "nao_se_aplica":
        item["pontos"] = p["pontos"][item["status"]]
    try:
        if float(item["confianca"]) < LIMIAR_CONFIANCA:
            item["revisar"] = True
            item["motivos_revisao"].append("confiança baixa")
    except (TypeError, ValueError):
        item["revisar"] = True
        item["motivos_revisao"].append("confiança inválida")
    return item


# ---------------------------------------------------------------- Claude ---

_claude_client: anthropic.Anthropic | None = None


def _chamar_claude(system: str, user: str, schema: dict):
    global _claude_client
    if not os.getenv("ANTHROPIC_API_KEY"):
        raise ErroClassificacao("ANTHROPIC_API_KEY não configurada no .env (necessária para o classificador 'claude')")
    if _claude_client is None:
        _claude_client = anthropic.Anthropic()  # lê ANTHROPIC_API_KEY do ambiente
    try:
        response = _claude_client.messages.create(
            model=config.CLAUDE_MODEL,
            max_tokens=2048,
            # O system (regras + questionário) é igual em todo áudio: cache reduz custo e latência.
            system=[{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}],
            messages=[{"role": "user", "content": user}],
            output_config={
                "effort": "low",
                "format": {"type": "json_schema", "schema": schema},
            },
        )
    except anthropic.AuthenticationError as e:
        raise ErroClassificacao("ANTHROPIC_API_KEY inválida ou revogada") from e
    except anthropic.RateLimitError as e:
        raise ErroClassificacao(f"Limite de requisições da API atingido: {e.message}") from e
    except anthropic.APIStatusError as e:
        raise ErroClassificacao(f"Erro da API Anthropic ({e.status_code}): {e.message}") from e
    except anthropic.APIConnectionError as e:
        raise ErroClassificacao("Falha de conexão com a API Anthropic") from e

    if response.stop_reason == "refusal":
        raise ErroClassificacao(f"Modelo recusou a requisição: {response.stop_details}")
    if response.stop_reason == "max_tokens":
        raise ErroClassificacao("Resposta cortada por max_tokens")
    texto = next(b.text for b in response.content if b.type == "text")
    return json.loads(texto), response.usage


def classificar_claude(perguntas, transcricao, pergunta_id=None) -> Classificacao:
    system, user, schema = _montar(perguntas, transcricao, pergunta_id)
    inicio = time.perf_counter()
    dados, usage = _chamar_claude(system, user, schema)
    segundos = time.perf_counter() - inicio

    tin = usage.input_tokens
    tcache_w = getattr(usage, "cache_creation_input_tokens", 0) or 0
    tcache_r = getattr(usage, "cache_read_input_tokens", 0) or 0
    tout = usage.output_tokens
    preco_in = config.CLAUDE_PRECO_ENTRADA / 1e6
    custo = (tin + tcache_w * 1.25 + tcache_r * 0.1) * preco_in + tout * config.CLAUDE_PRECO_SAIDA / 1e6
    return Classificacao(
        _validar(perguntas, dados, pergunta_id), segundos, tin + tcache_w + tcache_r, tout, custo,
        {"modelo": config.CLAUDE_MODEL, "tokens_cache_lidos": tcache_r},
    )


# ---------------------------------------------------------------- Ollama ---

def classificar_ollama(perguntas, transcricao, pergunta_id=None) -> Classificacao:
    system, user, schema = _montar(perguntas, transcricao, pergunta_id)
    payload = {
        "model": config.OLLAMA_MODEL,
        "stream": False,
        "format": schema,
        # num_ctx: o padrão do Ollama é pequeno e cortaria o questionário completo (~6 mil tokens).
        "options": {"temperature": 0, "num_ctx": 16384},
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
    }
    if config.OLLAMA_THINK in ("true", "false"):
        payload["think"] = config.OLLAMA_THINK == "true"

    inicio = time.perf_counter()
    try:
        r = requests.post(f"{config.OLLAMA_URL}/api/chat", json=payload, timeout=1800)
    except requests.RequestException as e:
        raise ErroClassificacao(f"Falha ao chamar o Ollama em {config.OLLAMA_URL}: {e}") from e
    segundos = time.perf_counter() - inicio

    if r.status_code == 404:
        raise ErroClassificacao(
            f"Modelo '{config.OLLAMA_MODEL}' não encontrado. Rode: docker compose exec ollama ollama pull {config.OLLAMA_MODEL}"
        )
    if r.status_code != 200:
        raise ErroClassificacao(f"Ollama respondeu {r.status_code}: {r.text[:500]}")
    corpo = r.json()
    try:
        dados = json.loads(corpo["message"]["content"])
    except (KeyError, json.JSONDecodeError) as e:
        raise ErroClassificacao(f"Resposta do Ollama não é JSON válido: {corpo.get('message')}") from e

    return Classificacao(
        _validar(perguntas, dados, pergunta_id), segundos,
        corpo.get("prompt_eval_count", 0), corpo.get("eval_count", 0), 0.0,
        {"modelo": config.OLLAMA_MODEL},
    )


CLASSIFICADORES = {"claude": classificar_claude, "ollama": classificar_ollama}


def classificar(nome: str, perguntas: list[dict], transcricao: str, pergunta_id: str | None = None) -> Classificacao:
    if nome not in CLASSIFICADORES:
        raise ErroClassificacao(f"Classificador desconhecido: {nome}. Use: {', '.join(CLASSIFICADORES)}")
    if pergunta_id and pergunta_id not in por_id(perguntas):
        raise ErroClassificacao(f"Pergunta '{pergunta_id}' não existe em perguntas.json")
    return CLASSIFICADORES[nome](perguntas, transcricao, pergunta_id)
