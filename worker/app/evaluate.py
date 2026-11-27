"""Avaliação: compara classificadores contra um gabarito.

Gabarito em data/esperado.csv (separador ';'):
    arquivo;perguntas
    audio01.m4a;adesao,efeito_colateral
    audio02.m4a;                         <- vazio = o áudio não responde nenhuma pergunta

Rodar (não usa fila nem banco):
    docker compose run --rm worker python -m app.evaluate                       # claude e ollama
    docker compose run --rm worker python -m app.evaluate --classificadores claude

A transcrição é feita uma vez por áudio e fica em data/cache (reaproveitada entre execuções).
"""
import argparse
import csv
import json
import statistics
from datetime import datetime

from . import config
from .classify import ErroClassificacao, classificar
from .perguntas import carregar_perguntas
from .transcribe import transcrever_com_cache


def ler_gabarito() -> list[tuple[str, set[str]]]:
    if not config.ESPERADO_PATH.exists():
        raise SystemExit(f"Crie {config.ESPERADO_PATH} (veja data/esperado.exemplo.csv)")
    linhas = []
    with config.ESPERADO_PATH.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f, delimiter=";"):
            ids = {i.strip() for i in (row.get("perguntas") or "").split(",") if i.strip()}
            linhas.append((row["arquivo"].strip(), ids))
    return linhas


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--classificadores", default="claude,ollama", help="lista separada por vírgula")
    args = p.parse_args()
    nomes = [n.strip() for n in args.classificadores.split(",") if n.strip()]

    perguntas = carregar_perguntas()
    ids_validos = {p["id"] for p in perguntas}
    gabarito = ler_gabarito()

    for arquivo, ids in gabarito:
        if desconhecidos := ids - ids_validos:
            raise SystemExit(f"{arquivo}: ids fora de perguntas.json: {desconhecidos}")

    # 1) Transcrição (uma vez por áudio)
    transcricoes: dict[str, str] = {}
    tempos_stt: list[float] = []
    for arquivo, _ in gabarito:
        caminho = config.AUDIOS_DIR / arquivo
        if not caminho.exists():
            print(f"[aviso] {arquivo} não existe em data/audios - ignorado")
            continue
        texto, seg = transcrever_com_cache(caminho)
        transcricoes[arquivo] = texto
        if seg:
            tempos_stt.append(seg)
            print(f"[stt] {arquivo}: {seg:.1f}s")

    config.RESULTADOS_DIR.mkdir(parents=True, exist_ok=True)
    carimbo = datetime.now().strftime("%Y%m%d_%H%M%S")
    resumo = []

    # 2) Classificação com cada backend
    for nome in nomes:
        tp = fp = fn = acertos_exatos = erros = 0
        tempos, custos = [], []
        saida = config.RESULTADOS_DIR / f"avaliacao_{nome}_{carimbo}.csv"
        with saida.open("w", encoding="utf-8-sig", newline="") as f:
            w = csv.writer(f, delimiter=";")
            w.writerow(["arquivo", "esperado", "previsto", "acertou", "segundos", "custo_usd", "detalhes"])
            for arquivo, esperado in gabarito:
                if arquivo not in transcricoes:
                    continue
                try:
                    clf = classificar(nome, perguntas, transcricoes[arquivo])
                except ErroClassificacao as e:
                    erros += 1
                    print(f"[{nome}] {arquivo}: ERRO {e}")
                    w.writerow([arquivo, ",".join(sorted(esperado)), "", "erro", "", "", str(e)])
                    continue
                previsto = {i["pergunta_id"] for i in clf.itens}
                tp += len(previsto & esperado)
                fp += len(previsto - esperado)
                fn += len(esperado - previsto)
                exato = previsto == esperado
                acertos_exatos += exato
                tempos.append(clf.segundos)
                custos.append(clf.custo_usd)
                print(f"[{nome}] {arquivo}: {'OK ' if exato else 'X  '} esperado={sorted(esperado)} previsto={sorted(previsto)} ({clf.segundos:.1f}s)")
                w.writerow([
                    arquivo, ",".join(sorted(esperado)), ",".join(sorted(previsto)),
                    "sim" if exato else "nao", f"{clf.segundos:.2f}", f"{clf.custo_usd:.6f}",
                    json.dumps(clf.itens, ensure_ascii=False),
                ])

        avaliados = len(tempos)
        precisao = tp / (tp + fp) if tp + fp else 1.0
        recall = tp / (tp + fn) if tp + fn else 1.0
        resumo.append({
            "classificador": nome,
            "avaliados": avaliados,
            "erros": erros,
            "acerto_exato": acertos_exatos / avaliados if avaliados else 0.0,
            "precisao": precisao,
            "recall": recall,
            "f1": 2 * precisao * recall / (precisao + recall) if precisao + recall else 0.0,
            "seg_medio": statistics.mean(tempos) if tempos else 0.0,
            "custo_medio_usd": statistics.mean(custos) if custos else 0.0,
            "arquivo": saida.name,
        })

    # 3) Resumo
    print("\n================ RESUMO ================")
    if tempos_stt:
        print(f"Whisper ({config.WHISPER_MODEL}): {statistics.mean(tempos_stt):.1f}s médios por áudio (novos nesta execução)")
    print(f"{'classificador':<14}{'n':>4}{'erros':>7}{'exato':>8}{'precisão':>10}{'recall':>8}{'F1':>7}{'seg':>7}{'US$/áudio':>11}")
    for r in resumo:
        if r["avaliados"] == 0:
            print(f"{r['classificador']:<14}{0:>4}{r['erros']:>7}   sem resultados (veja os erros acima)")
            continue
        print(
            f"{r['classificador']:<14}{r['avaliados']:>4}{r['erros']:>7}{r['acerto_exato']:>8.0%}{r['precisao']:>10.0%}"
            f"{r['recall']:>8.0%}{r['f1']:>7.2f}{r['seg_medio']:>7.1f}{r['custo_medio_usd']:>11.5f}"
        )
    print("\nDetalhes por áudio em data/resultados/: " + ", ".join(r["arquivo"] for r in resumo))
    print("exato = acertou exatamente o conjunto de perguntas | precisão = das previstas, quantas certas | recall = das esperadas, quantas encontradas")


if __name__ == "__main__":
    main()
