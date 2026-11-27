"""Worker: consome a fila (tabela jobs), transcreve e classifica.

Rodar: docker compose up -d worker   (ou: python -m app.worker)
"""
import time
import traceback
from dataclasses import asdict

from . import config, db
from .classify import ErroClassificacao, classificar
from .perguntas import carregar_perguntas
from .transcribe import transcrever

INTERVALO_OCIOSO_SEG = 2


def processar(conn, job: dict) -> None:
    inicio = time.perf_counter()
    audio = config.AUDIOS_DIR / job["audio_path"]
    transcricao = None
    try:
        if not audio.exists():
            raise FileNotFoundError(f"Áudio não encontrado: {audio}")
        transcricao, seg_stt = transcrever(audio)
        perguntas = carregar_perguntas()  # recarrega a cada job: dá para editar a lista sem reiniciar
        clf = classificar(job["classificador"], perguntas, transcricao, job.get("pergunta_id"))
        resultado = {
            "item": clf.item,
            "pergunta_informada": bool(job.get("pergunta_id")),
            "metricas": {
                "segundos_transcricao": round(seg_stt, 2),
                "segundos_classificacao": round(clf.segundos, 2),
                "tokens_entrada": clf.tokens_entrada,
                "tokens_saida": clf.tokens_saida,
                "custo_usd": round(clf.custo_usd, 6),
                **clf.extras,
            },
        }
        db.concluir_job(conn, job["id"], transcricao, resultado, time.perf_counter() - inicio)
        it = clf.item
        alerta = " [REVISAR]" if it["revisar"] else ""
        print(f"[job {job['id']}] ok - item {it['pergunta_id']} = {it['status']}{alerta} em {time.perf_counter() - inicio:.1f}s")
    except (ErroClassificacao, FileNotFoundError) as e:
        db.falhar_job(conn, job["id"], str(e), transcricao)
        print(f"[job {job['id']}] erro: {e}")
    except Exception:
        db.falhar_job(conn, job["id"], traceback.format_exc(), transcricao)
        print(f"[job {job['id']}] erro inesperado:\n{traceback.format_exc()}")


def main() -> None:
    print("[worker] iniciado, aguardando jobs...")
    while True:
        try:
            with db.conectar() as conn:
                while True:
                    job = db.pegar_proximo_job(conn)
                    if job is None:
                        time.sleep(INTERVALO_OCIOSO_SEG)
                        continue
                    processar(conn, job)
        except Exception as e:  # queda do banco etc.: espera e reconecta
            print(f"[worker] falha de conexão ({e}); tentando de novo em 5s")
            time.sleep(5)


if __name__ == "__main__":
    main()
