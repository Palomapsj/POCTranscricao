import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from . import config


def conectar() -> psycopg.Connection:
    return psycopg.connect(config.DATABASE_URL, row_factory=dict_row, autocommit=True)


def pegar_proximo_job(conn: psycopg.Connection) -> dict | None:
    """Reserva o próximo job pendente. SKIP LOCKED permite vários workers em paralelo."""
    return conn.execute(
        """
        UPDATE jobs SET status = 'processando', atualizado_em = now()
        WHERE id = (
            SELECT id FROM jobs WHERE status = 'pendente'
            ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1
        )
        RETURNING *
        """
    ).fetchone()


def concluir_job(conn, job_id: int, transcricao: str, resultado: dict, duracao: float) -> None:
    conn.execute(
        """UPDATE jobs SET status='concluido', transcricao=%s, resultado=%s, duracao_seg=%s, atualizado_em=now()
           WHERE id=%s""",
        (transcricao, Jsonb(resultado), round(duracao, 2), job_id),
    )


def falhar_job(conn, job_id: int, erro: str, transcricao: str | None = None) -> None:
    conn.execute(
        "UPDATE jobs SET status='erro', erro=%s, transcricao=COALESCE(%s, transcricao), atualizado_em=now() WHERE id=%s",
        (erro[-2000:], transcricao, job_id),  # final do traceback = onde está a causa
    )


def criar_job(conn, audio_path: str, classificador: str) -> int:
    return conn.execute(
        "INSERT INTO jobs (audio_path, classificador) VALUES (%s, %s) RETURNING id",
        (audio_path, classificador),
    ).fetchone()["id"]
