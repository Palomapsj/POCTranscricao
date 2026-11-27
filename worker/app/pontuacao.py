"""Cálculo da nota da auditoria.

Regra: 'Não se aplica' sai do total possível. Itens não avaliados (sem áudio) também ficam fora
do total, mas são listados à parte para o auditor saber o que falta.
"""
from .perguntas import ROTULO


def pontos_item(p: dict, status: str) -> tuple[int, int]:
    """(pontos obtidos, pontos possíveis). NA = (0, 0): não entra na conta."""
    if status == "nao_se_aplica":
        return 0, 0
    return p["pontos"].get(status, 0), p["pontos"]["conforme"]


def consolidar(perguntas: list[dict], respostas: dict[str, str]) -> dict:
    """respostas: {pergunta_id: status}. Retorna totais gerais e por seção."""
    secoes: dict[str, dict] = {}
    total = {"obtidos": 0, "possiveis": 0, "avaliados": 0, "nao_se_aplica": 0, "nao_avaliados": 0}
    for p in perguntas:
        s = secoes.setdefault(p["secao"], {"secao": p["secao"], "obtidos": 0, "possiveis": 0,
                                            "avaliados": 0, "nao_se_aplica": 0, "nao_avaliados": 0,
                                            "maximo_secao": 0})
        s["maximo_secao"] += p["pontos"]["conforme"]
        status = respostas.get(p["id"])
        if status is None:
            s["nao_avaliados"] += 1
            total["nao_avaliados"] += 1
            continue
        obtidos, possiveis = pontos_item(p, status)
        for alvo in (s, total):
            alvo["obtidos"] += obtidos
            alvo["possiveis"] += possiveis
            alvo["avaliados"] += 1
            if status == "nao_se_aplica":
                alvo["nao_se_aplica"] += 1

    for alvo in [total, *secoes.values()]:
        alvo["percentual"] = round(100 * alvo["obtidos"] / alvo["possiveis"], 1) if alvo["possiveis"] else None
    total["maximo_questionario"] = sum(p["pontos"]["conforme"] for p in perguntas)
    return {"total": total, "secoes": list(secoes.values())}


def rotulo(status: str | None) -> str:
    return ROTULO.get(status or "", status or "-")
