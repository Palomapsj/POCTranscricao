"""Avaliação: compara classificadores contra um gabarito de auditoria.

Gabarito em data/esperado.csv (separador ';'), um áudio por linha:
    arquivo;pergunta;status
    a01.wav;1.1;conforme
    a02.wav;7.7;nao_conforme
status: conforme | parcial | nao_conforme | nao_se_aplica

Modos:
  informada   -> o item é passado para a IA (como no app); mede só o acerto do status
  identificar -> a IA precisa descobrir o item; mede acerto do item e do status
  ambos       -> roda os dois

Rodar (não usa fila nem banco):
    docker compose run --rm worker python -m app.evaluate
    docker compose run --rm worker python -m app.evaluate --classificadores claude --modo ambos
"""
import argparse
import csv
import statistics
from collections import Counter
from datetime import datetime

from . import config
from .classify import ErroClassificacao, classificar
from .perguntas import STATUS, carregar_perguntas, opcoes_permitidas, por_id
from .pontuacao import consolidar
from .transcribe import transcrever_com_cache


def ler_gabarito(mapa: dict) -> list[tuple[str, str, str]]:
    if not config.ESPERADO_PATH.exists():
        raise SystemExit(f"Crie {config.ESPERADO_PATH} (veja data/amostras/esperado.csv)")
    linhas = []
    with config.ESPERADO_PATH.open(encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f, delimiter=";")
        if not {"arquivo", "pergunta", "status"} <= set(reader.fieldnames or []):
            raise SystemExit("esperado.csv precisa das colunas: arquivo;pergunta;status")
        for row in reader:
            arq, pid, st = row["arquivo"].strip(), row["pergunta"].strip(), row["status"].strip()
            if pid not in mapa:
                raise SystemExit(f"{arq}: item '{pid}' não existe em perguntas.json")
            if st not in STATUS or st not in opcoes_permitidas(mapa[pid]):
                raise SystemExit(f"{arq}: status '{st}' inválido para o item {pid}")
            linhas.append((arq, pid, st))
    return linhas


def avaliar(nome, modo, gabarito, transcricoes, perguntas, carimbo):
    acertos_status = acertos_item = acertos_ambos = erros = revisar = 0
    tempos, custos = [], []
    confusao: Counter = Counter()
    esperadas, previstas = {}, {}
    saida = config.RESULTADOS_DIR / f"avaliacao_{nome}_{modo}_{carimbo}.csv"
    with saida.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["arquivo", "item_esperado", "item_previsto", "status_esperado", "status_previsto",
                    "acertou", "confianca", "revisar", "segundos", "custo_usd", "comentario", "evidencia"])
        for arq, pid, st in gabarito:
            if arq not in transcricoes:
                continue
            try:
                clf = classificar(nome, perguntas, transcricoes[arq], pid if modo == "informada" else None)
            except ErroClassificacao as e:
                erros += 1
                print(f"[{nome}/{modo}] {arq}: ERRO {e}")
                w.writerow([arq, pid, "", st, "", "erro", "", "", "", "", str(e), ""])
                continue
            it = clf.item
            ok_item = it["pergunta_id"] == pid
            ok_status = it["status"] == st
            ok = ok_item and ok_status
            acertos_item += ok_item
            acertos_status += ok_status if ok_item else 0
            acertos_ambos += ok
            revisar += bool(it["revisar"])
            confusao[(st, it["status"])] += 1
            tempos.append(clf.segundos)
            custos.append(clf.custo_usd)
            esperadas[pid] = st
            if it["pergunta_id"]:
                previstas[it["pergunta_id"]] = it["status"]
            marca = "OK " if ok else "X  "
            item_txt = "" if modo == "informada" else f" item {pid}->{it['pergunta_id']}"
            print(f"[{nome}/{modo}] {arq}: {marca}{item_txt} status {st}->{it['status']}"
                  f"{' (revisar)' if it['revisar'] else ''} ({clf.segundos:.1f}s)")
            w.writerow([arq, pid, it["pergunta_id"], st, it["status"], "sim" if ok else "nao", it["confianca"],
                        "sim" if it["revisar"] else "nao", f"{clf.segundos:.2f}", f"{clf.custo_usd:.6f}",
                        it["comentario"], it["evidencia"]])

    n = len(tempos)
    nota_esp = consolidar(perguntas, esperadas)["total"]
    nota_prev = consolidar(perguntas, previstas)["total"]
    return {
        "nome": nome, "modo": modo, "n": n, "erros": erros, "revisar": revisar,
        "item": acertos_item / n if n else 0.0,
        "status": acertos_status / acertos_item if acertos_item else 0.0,
        "ambos": acertos_ambos / n if n else 0.0,
        "seg": statistics.mean(tempos) if tempos else 0.0,
        "custo": statistics.mean(custos) if custos else 0.0,
        "nota_esp": nota_esp["percentual"], "nota_prev": nota_prev["percentual"],
        "confusao": confusao, "arquivo": saida.name,
    }


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--classificadores", default="claude,ollama", help="lista separada por vírgula")
    p.add_argument("--modo", choices=["informada", "identificar", "ambos"], default="informada")
    args = p.parse_args()
    nomes = [n.strip() for n in args.classificadores.split(",") if n.strip()]
    modos = ["informada", "identificar"] if args.modo == "ambos" else [args.modo]

    perguntas = carregar_perguntas()
    gabarito = ler_gabarito(por_id(perguntas))

    transcricoes: dict[str, str] = {}
    for arq, _, _ in gabarito:
        caminho = config.AUDIOS_DIR / arq
        if not caminho.exists():
            print(f"[aviso] {arq} não existe em data/audios - ignorado")
            continue
        texto, seg = transcrever_com_cache(caminho)
        transcricoes[arq] = texto
        if seg:
            print(f"[stt] {arq}: {seg:.1f}s")

    config.RESULTADOS_DIR.mkdir(parents=True, exist_ok=True)
    carimbo = datetime.now().strftime("%Y%m%d_%H%M%S")
    resumo = [avaliar(nome, modo, gabarito, transcricoes, perguntas, carimbo) for nome in nomes for modo in modos]

    print("\n==================== RESUMO ====================")
    print(f"{'modelo':<10}{'modo':<13}{'n':>4}{'erros':>7}{'item':>7}{'status':>8}{'tudo':>7}"
          f"{'revisar':>9}{'seg':>7}{'US$/áudio':>11}{'nota esp/prev':>16}")
    for r in resumo:
        if r["n"] == 0:
            print(f"{r['nome']:<10}{r['modo']:<13}{0:>4}{r['erros']:>7}   sem resultados (veja os erros acima)")
            continue
        item = "-" if r["modo"] == "informada" else f"{r['item']:.0%}"
        notas = f"{r['nota_esp']}%/{r['nota_prev']}%" if r["modo"] == "informada" else "-"
        print(f"{r['nome']:<10}{r['modo']:<13}{r['n']:>4}{r['erros']:>7}{item:>7}{r['status']:>8.0%}"
              f"{r['ambos']:>7.0%}{r['revisar']:>9}{r['seg']:>7.1f}{r['custo']:>11.5f}{notas:>16}")
    for r in resumo:
        erradas = {k: v for k, v in r["confusao"].items() if k[0] != k[1]}
        if erradas:
            txt = ", ".join(f"{e}->{pr} ({q}x)" for (e, pr), q in erradas.items())
            print(f"  confusões {r['nome']}/{r['modo']}: {txt}")
    print("\nitem = acertou qual item o áudio avalia | status = acertou o status (quando o item estava certo)"
          " | tudo = item e status certos")
    print("Detalhes por áudio em data/resultados/: " + ", ".join(r["arquivo"] for r in resumo))


if __name__ == "__main__":
    main()
