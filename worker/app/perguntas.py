"""Questionário de auditoria: carga, opções permitidas e textos de apoio."""
import json

from . import config

STATUS = ["nao_conforme", "parcial", "conforme", "nao_se_aplica"]
ROTULO = {
    "nao_conforme": "Não conforme",
    "parcial": "Parcial",
    "conforme": "Conforme",
    "nao_se_aplica": "Não se aplica",
}


def carregar_perguntas() -> list[dict]:
    """Lê data/perguntas.json (lista de itens com id, secao, texto, pontos, nao_se_aplica, criterio?)."""
    perguntas = json.loads(config.PERGUNTAS_PATH.read_text(encoding="utf-8"))
    ids = [p["id"] for p in perguntas]
    if len(ids) != len(set(ids)):
        raise ValueError("perguntas.json tem ids repetidos")
    for p in perguntas:
        if "conforme" not in p.get("pontos", {}):
            raise ValueError(f"Item {p['id']} sem pontos de 'conforme'")
    return perguntas


def por_id(perguntas: list[dict]) -> dict[str, dict]:
    return {p["id"]: p for p in perguntas}


def opcoes_permitidas(p: dict) -> list[str]:
    opcoes = ["nao_conforme"]
    if "parcial" in p["pontos"]:
        opcoes.append("parcial")
    opcoes.append("conforme")
    if p.get("nao_se_aplica", True):
        opcoes.append("nao_se_aplica")
    return opcoes


def descrever_opcoes(p: dict) -> str:
    partes = []
    for s in opcoes_permitidas(p):
        if s == "nao_se_aplica":
            partes.append("nao_se_aplica")
        else:
            partes.append(f"{s} ({p['pontos'][s]} pts)")
    return " | ".join(partes)


def descrever_item(p: dict) -> str:
    linha = f"[{p['id']}] {p['texto']}\n    opções: {descrever_opcoes(p)}"
    if p.get("criterio"):
        linha += f"\n    critério: {p['criterio']}"
    return linha
