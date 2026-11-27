"""Enfileira áudios, consulta resultados e gera o relatório da auditoria.

  python -m app.enqueue add audio.m4a --auditoria hotel-x --pergunta 1.1 [--classificador ollama]
  python -m app.enqueue add audio.m4a --auditoria hotel-x            # sem --pergunta: a IA identifica o item
  python -m app.enqueue add-all --auditoria hotel-x                   # todos os áudios de data/audios
  python -m app.enqueue status [--auditoria hotel-x] [--limite 20]
  python -m app.enqueue show 7
  python -m app.enqueue relatorio hotel-x                             # nota consolidada + CSV
"""
import argparse
import csv
import json
import textwrap

from . import config, db
from .perguntas import carregar_perguntas, por_id
from .pontuacao import consolidar, rotulo

EXTENSOES = {".wav", ".mp3", ".m4a", ".ogg", ".opus", ".webm", ".flac", ".aac"}


def _item(job: dict) -> dict:
    return (job.get("resultado") or {}).get("item") or {}


def cmd_add(conn, args, perguntas):
    if not (config.AUDIOS_DIR / args.arquivo).exists():
        raise SystemExit(f"Arquivo não encontrado em data/audios: {args.arquivo}")
    if args.pergunta and args.pergunta not in por_id(perguntas):
        raise SystemExit(f"Pergunta '{args.pergunta}' não existe em data/perguntas.json")
    job_id = db.criar_job(conn, args.arquivo, args.classificador, args.auditoria, args.pergunta)
    modo = f"pergunta {args.pergunta}" if args.pergunta else "pergunta será identificada pela IA"
    print(f"job {job_id} criado ({modo}, auditoria: {args.auditoria or '-'})")


def cmd_add_all(conn, args, _perguntas):
    arquivos = sorted(f for f in config.AUDIOS_DIR.iterdir() if f.suffix.lower() in EXTENSOES)
    for f in arquivos:
        print(f"job {db.criar_job(conn, f.name, args.classificador, args.auditoria)} criado: {f.name}")
    if not arquivos:
        print("Nenhum áudio em data/audios")


def cmd_status(conn, args, _perguntas):
    if args.auditoria:
        rows = conn.execute("SELECT * FROM jobs WHERE auditoria=%s ORDER BY id DESC LIMIT %s",
                            (args.auditoria, args.limite)).fetchall()
    else:
        rows = conn.execute("SELECT * FROM jobs ORDER BY id DESC LIMIT %s", (args.limite,)).fetchall()
    print(f"{'id':>5}  {'status':<11} {'clf':<7} {'auditoria':<16} {'item':<6} {'resultado':<16} arquivo")
    for r in rows:
        it = _item(r)
        res = (rotulo(it.get("status")) if it.get("pergunta_id") else "sem item") if it else ""
        if it.get("revisar"):
            res += " (!)"
        print(f"{r['id']:>5}  {r['status']:<11} {r['classificador']:<7} {(r['auditoria'] or '-'):<16} "
              f"{(it.get('pergunta_id') or r['pergunta_id'] or '?'):<6} {res:<16} {r['audio_path']}")
    print("(!) = precisa de revisão humana")


def cmd_show(conn, args, perguntas):
    r = conn.execute("SELECT * FROM jobs WHERE id = %s", (args.id,)).fetchone()
    if not r:
        raise SystemExit("Job não encontrado")
    print(f"Job {r['id']}  |  {r['audio_path']}  |  status: {r['status']}  |  classificador: {r['classificador']}"
          f"  |  auditoria: {r['auditoria'] or '-'}")
    print(f"\nTranscrição:\n{textwrap.fill(r['transcricao'] or '-', 100)}")
    if r["erro"]:
        print(f"\nErro:\n{r['erro']}")
    it = _item(r)
    if it:
        p = por_id(perguntas).get(it.get("pergunta_id") or "")
        origem = "informado" if (r["resultado"] or {}).get("pergunta_informada") else "identificado pela IA"
        print("\n--- Resultado ---")
        print(f"Item      : {it.get('pergunta_id') or '-'} ({origem})")
        if p:
            print(f"            {textwrap.fill(p['texto'], 90, subsequent_indent=' ' * 12)}")
        pts = f"{it['pontos']} de {p['pontos']['conforme']} pts" if p and it.get("pontos") is not None else "fora da nota"
        print(f"Status    : {rotulo(it.get('status'))}  ({pts})")
        print(f"Comentário: {it.get('comentario')}")
        print(f"Evidência : \"{it.get('evidencia')}\"")
        print(f"Confiança : {it.get('confianca')}")
        if it.get("revisar"):
            print(f"REVISAR   : {'; '.join(it.get('motivos_revisao', []))}")
        print("\nMétricas: " + json.dumps((r["resultado"] or {}).get("metricas", {}), ensure_ascii=False))


def cmd_relatorio(conn, args, perguntas):
    jobs = db.jobs_da_auditoria(conn, args.auditoria)
    if not jobs:
        raise SystemExit(f"Nenhum job na auditoria '{args.auditoria}'")

    # Último áudio concluído e válido de cada item vale (permite regravar um item).
    respostas, origem, revisar, pendentes = {}, {}, [], []
    for j in jobs:
        if j["status"] in ("pendente", "processando"):
            pendentes.append(j)
            continue
        it = _item(j)
        if j["status"] != "concluido" or not it:
            continue
        if it.get("revisar"):
            revisar.append((j, it))
        if it.get("pergunta_id") and it.get("status") and not any("não é permitido" in m for m in it.get("motivos_revisao", [])):
            respostas[it["pergunta_id"]] = it["status"]
            origem[it["pergunta_id"]] = (j, it)

    nota = consolidar(perguntas, respostas)
    t = nota["total"]
    print(f"AUDITORIA: {args.auditoria}")
    print(f"Áudios: {len(jobs)}  |  pendentes: {len(pendentes)}  |  com erro: {sum(j['status'] == 'erro' for j in jobs)}")
    pct = f"{t['percentual']}%" if t["percentual"] is not None else "-"
    print(f"\nNOTA: {t['obtidos']} de {t['possiveis']} pts possíveis = {pct}")
    print(f"Itens avaliados: {t['avaliados']} (dos quais {t['nao_se_aplica']} não se aplica)  |  "
          f"não avaliados: {t['nao_avaliados']} de {len(perguntas)}  |  máximo do questionário: {t['maximo_questionario']}")

    print(f"\n{'Seção':<58}{'pts':>10}{'%':>8}{'aval.':>7}")
    for s in nota["secoes"]:
        if s["avaliados"] == 0:
            continue
        pct_s = f"{s['percentual']}%" if s["percentual"] is not None else "NA"
        print(f"{s['secao'][:57]:<58}{s['obtidos']:>4}/{s['possiveis']:<5}{pct_s:>8}{s['avaliados']:>7}")

    mapa = por_id(perguntas)
    print("\nItens:")
    for pid in sorted(respostas, key=lambda x: [int(n) for n in x.split(".")]):
        j, it = origem[pid]
        pts = "" if it.get("pontos") is None else f"{it['pontos']}/{mapa[pid]['pontos']['conforme']}"
        flag = " (!)" if it.get("revisar") else ""
        print(f"  {pid:<6} {rotulo(it['status']):<14}{pts:>8}  {it.get('comentario', '')[:80]}{flag}")

    if revisar:
        print("\nPrecisam de revisão humana:")
        for j, it in revisar:
            print(f"  job {j['id']} ({j['audio_path']}): item {it.get('pergunta_id') or '?'} - {'; '.join(it['motivos_revisao'])}")

    config.RESULTADOS_DIR.mkdir(parents=True, exist_ok=True)
    saida = config.RESULTADOS_DIR / f"relatorio_{args.auditoria}.csv"
    with saida.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["item", "secao", "pergunta", "status", "pontos", "pontos_possiveis", "comentario",
                    "evidencia", "confianca", "revisar", "job", "audio"])
        for p in perguntas:
            if p["id"] in origem:
                j, it = origem[p["id"]]
                possiveis = 0 if it["status"] == "nao_se_aplica" else p["pontos"]["conforme"]
                w.writerow([p["id"], p["secao"], p["texto"], rotulo(it["status"]), it.get("pontos") or 0, possiveis,
                            it.get("comentario"), it.get("evidencia"), it.get("confianca"),
                            "sim" if it.get("revisar") else "nao", j["id"], j["audio_path"]])
            else:
                w.writerow([p["id"], p["secao"], p["texto"], "Não avaliado", "", "", "", "", "", "", "", ""])
    print(f"\nCSV completo (123 itens): data/resultados/{saida.name}")


def main() -> None:
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)

    a = sub.add_parser("add", help="enfileira um áudio de data/audios")
    a.add_argument("arquivo")
    a.add_argument("--auditoria", help="identificador da auditoria (agrupa os áudios)")
    a.add_argument("--pergunta", help="id do item (ex.: 1.1). Sem ele, a IA identifica o item")
    a.add_argument("--classificador", default=config.CLASSIFICADOR_PADRAO)

    aa = sub.add_parser("add-all", help="enfileira todos os áudios de data/audios (item identificado pela IA)")
    aa.add_argument("--auditoria")
    aa.add_argument("--classificador", default=config.CLASSIFICADOR_PADRAO)

    s = sub.add_parser("status", help="lista os últimos jobs")
    s.add_argument("--auditoria")
    s.add_argument("--limite", type=int, default=20)

    sh = sub.add_parser("show", help="mostra transcrição e resultado de um job")
    sh.add_argument("id", type=int)

    r = sub.add_parser("relatorio", help="nota consolidada de uma auditoria + CSV")
    r.add_argument("auditoria")

    args = p.parse_args()
    perguntas = carregar_perguntas()
    comandos = {"add": cmd_add, "add-all": cmd_add_all, "status": cmd_status, "show": cmd_show,
                "relatorio": cmd_relatorio}
    with db.conectar() as conn:
        comandos[args.cmd](conn, args, perguntas)


if __name__ == "__main__":
    main()
