"""Enfileira áudios e consulta resultados.

  docker compose run --rm worker python -m app.enqueue add exemplo.m4a [--classificador ollama]
  docker compose run --rm worker python -m app.enqueue add-all [--classificador claude]
  docker compose run --rm worker python -m app.enqueue status [--limite 20]
  docker compose run --rm worker python -m app.enqueue show 7
"""
import argparse
import json

from . import config, db

EXTENSOES = {".wav", ".mp3", ".m4a", ".ogg", ".opus", ".webm", ".flac", ".aac"}


def main() -> None:
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)

    a = sub.add_parser("add", help="enfileira um arquivo de data/audios")
    a.add_argument("arquivo")
    a.add_argument("--classificador", default=config.CLASSIFICADOR_PADRAO)

    aa = sub.add_parser("add-all", help="enfileira todos os áudios de data/audios")
    aa.add_argument("--classificador", default=config.CLASSIFICADOR_PADRAO)

    s = sub.add_parser("status", help="lista os últimos jobs")
    s.add_argument("--limite", type=int, default=20)

    sh = sub.add_parser("show", help="mostra transcrição e resultado de um job")
    sh.add_argument("id", type=int)

    args = p.parse_args()

    with db.conectar() as conn:
        if args.cmd == "add":
            if not (config.AUDIOS_DIR / args.arquivo).exists():
                raise SystemExit(f"Arquivo não encontrado em data/audios: {args.arquivo}")
            print(f"job {db.criar_job(conn, args.arquivo, args.classificador)} criado")

        elif args.cmd == "add-all":
            arquivos = sorted(f for f in config.AUDIOS_DIR.iterdir() if f.suffix.lower() in EXTENSOES)
            for f in arquivos:
                print(f"job {db.criar_job(conn, f.name, args.classificador)} criado: {f.name}")
            if not arquivos:
                print("Nenhum áudio em data/audios")

        elif args.cmd == "status":
            rows = conn.execute(
                "SELECT id, audio_path, classificador, status, duracao_seg, criado_em FROM jobs ORDER BY id DESC LIMIT %s",
                (args.limite,),
            ).fetchall()
            for r in rows:
                print(f"{r['id']:>5}  {r['status']:<12} {r['classificador']:<8} {str(r['duracao_seg'] or ''):>8}s  {r['audio_path']}")

        elif args.cmd == "show":
            r = conn.execute("SELECT * FROM jobs WHERE id = %s", (args.id,)).fetchone()
            if not r:
                raise SystemExit("Job não encontrado")
            print(f"Arquivo: {r['audio_path']}  |  Status: {r['status']}  |  Classificador: {r['classificador']}")
            print(f"\nTranscrição:\n{r['transcricao'] or '-'}")
            if r["erro"]:
                print(f"\nErro:\n{r['erro']}")
            if r["resultado"]:
                print("\nResultado:\n" + json.dumps(r["resultado"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
