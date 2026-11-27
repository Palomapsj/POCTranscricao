import json

from . import config


def carregar_perguntas() -> list[dict]:
    """Lê data/perguntas.json: [{"id": "...", "texto": "..."}, ...]"""
    perguntas = json.loads(config.PERGUNTAS_PATH.read_text(encoding="utf-8"))
    ids = [p["id"] for p in perguntas]
    if len(ids) != len(set(ids)):
        raise ValueError("perguntas.json tem ids repetidos")
    return perguntas
