"""Classificação da transcrição contra a lista de perguntas.

Dois backends com o MESMO prompt e o MESMO JSON Schema, para comparação justa:
  - claude: API Anthropic (Haiku 5.5 por padrão) com saída estruturada
  - ollama: LLM local (Qwen3 8B por padrão) com `format` = JSON Schema
"""
import json
import os
import time
from dataclasses import dataclass, field

import anthropic
import requests

from . import config

SYSTEM_PROMPT = """Você classifica transcrições de áudios gravados por usuários em português do Brasil.

Você recebe uma LISTA DE PERGUNTAS (cada uma com um id) e a TRANSCRIÇÃO de um áudio.
Sua tarefa: identificar quais perguntas da lista o usuário respondeu ou abordou no áudio.

Regras:
- Inclua uma pergunta somente se o áudio trouxer informação que a responda (inclusive respostas negativas, como "não tive febre").
- Para cada pergunta incluída, informe:
  - resposta: a resposta do usuário, resumida em uma frase curta e fiel ao que foi dito.
  - evidencia: o trecho literal da transcrição que sustenta a resposta.
  - confianca: um número de 0 a 1 indicando quão seguro você está.
- Não invente informações. Se nada no áudio responder a pergunta, não a inclua.
- Se o áudio não responder nenhuma pergunta, retorne a lista "itens" vazia.
- A transcrição é automática e pode conter erros de reconhecimento; interprete com bom senso."""


def montar_schema(ids_perguntas: list[str]) -> dict:
    return {
        "type": "object",
        "properties": {
            "itens": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "pergunta_id": {"type": "string", "enum": ids_perguntas},
                        "resposta": {"type": "string"},
                        "evidencia": {"type": "string"},
                        "confianca": {"type": "number"},
                    },
                    "required": ["pergunta_id", "resposta", "evidencia", "confianca"],
                    "additionalProperties": False,
                },
            }
        },
        "required": ["itens"],
        "additionalProperties": False,
    }


def montar_mensagem_usuario(perguntas: list[dict], transcricao: str) -> str:
    lista = "\n".join(f"- [{p['id']}] {p['texto']}" for p in perguntas)
    return f"LISTA DE PERGUNTAS:\n{lista}\n\nTRANSCRIÇÃO DO ÁUDIO:\n\"\"\"\n{transcricao}\n\"\"\""


@dataclass
class Classificacao:
    itens: list[dict]
    segundos: float
    tokens_entrada: int = 0
    tokens_saida: int = 0
    custo_usd: float = 0.0
    extras: dict = field(default_factory=dict)


class ErroClassificacao(Exception):
    pass


# ---------------------------------------------------------------- Claude ---

_claude_client: anthropic.Anthropic | None = None


def classificar_claude(perguntas: list[dict], transcricao: str) -> Classificacao:
    global _claude_client
    if not os.getenv("ANTHROPIC_API_KEY"):
        raise ErroClassificacao("ANTHROPIC_API_KEY não configurada no .env (necessária para o classificador 'claude')")
    if _claude_client is None:
        _claude_client = anthropic.Anthropic()  # lê ANTHROPIC_API_KEY do ambiente

    schema = montar_schema([p["id"] for p in perguntas])
    inicio = time.perf_counter()
    try:
        response = _claude_client.messages.create(
            model=config.CLAUDE_MODEL,
            max_tokens=4096,
            system=SYSTEM_PROMPT,
            messages=[{"role": "user", "content": montar_mensagem_usuario(perguntas, transcricao)}],
            output_config={
                "effort": "low",  # classificação simples: menos raciocínio, mais barato e rápido
                "format": {"type": "json_schema", "schema": schema},
            },
        )
    except anthropic.AuthenticationError as e:
        raise ErroClassificacao("ANTHROPIC_API_KEY inválida ou ausente no .env") from e
    except anthropic.RateLimitError as e:
        raise ErroClassificacao(f"Limite de requisições da API atingido: {e.message}") from e
    except anthropic.APIStatusError as e:
        raise ErroClassificacao(f"Erro da API Anthropic ({e.status_code}): {e.message}") from e
    except anthropic.APIConnectionError as e:
        raise ErroClassificacao("Falha de conexão com a API Anthropic") from e
    segundos = time.perf_counter() - inicio

    if response.stop_reason == "refusal":
        raise ErroClassificacao(f"Modelo recusou a requisição: {response.stop_details}")
    if response.stop_reason == "max_tokens":
        raise ErroClassificacao("Resposta cortada por max_tokens")

    texto = next(b.text for b in response.content if b.type == "text")
    dados = json.loads(texto)

    tin, tout = response.usage.input_tokens, response.usage.output_tokens
    custo = tin / 1e6 * config.CLAUDE_PRECO_ENTRADA + tout / 1e6 * config.CLAUDE_PRECO_SAIDA
    return Classificacao(dados["itens"], segundos, tin, tout, custo, {"modelo": config.CLAUDE_MODEL})


# ---------------------------------------------------------------- Ollama ---

def classificar_ollama(perguntas: list[dict], transcricao: str) -> Classificacao:
    schema = montar_schema([p["id"] for p in perguntas])
    payload = {
        "model": config.OLLAMA_MODEL,
        "stream": False,
        "format": schema,
        "options": {"temperature": 0},
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": montar_mensagem_usuario(perguntas, transcricao)},
        ],
    }
    if config.OLLAMA_THINK in ("true", "false"):
        payload["think"] = config.OLLAMA_THINK == "true"

    inicio = time.perf_counter()
    try:
        r = requests.post(f"{config.OLLAMA_URL}/api/chat", json=payload, timeout=900)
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

    # Modelos locais às vezes ignoram o enum: descarta ids que não existem na lista.
    ids_validos = {p["id"] for p in perguntas}
    itens = [i for i in dados.get("itens", []) if i.get("pergunta_id") in ids_validos]

    return Classificacao(
        itens,
        segundos,
        corpo.get("prompt_eval_count", 0),
        corpo.get("eval_count", 0),
        0.0,
        {"modelo": config.OLLAMA_MODEL},
    )


CLASSIFICADORES = {
    "claude": classificar_claude,
    "ollama": classificar_ollama,
}


def classificar(nome: str, perguntas: list[dict], transcricao: str) -> Classificacao:
    try:
        fn = CLASSIFICADORES[nome]
    except KeyError:
        raise ErroClassificacao(f"Classificador desconhecido: {nome}. Use: {', '.join(CLASSIFICADORES)}")
    return fn(perguntas, transcricao)
