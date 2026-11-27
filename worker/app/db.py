import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from . import config

_MIGRACOES = [
    "ALTER TABLE jobs ADD COLUMN IF NOT EXISTS auditoria TEXT",
    "ALTER TABLE jobs ADD COLUMN IF NOT EXISTS pergunta_id TEXT",
    "CREATE INDEX IF NOT EXISTS ix_jobs_auditoria ON jobs (auditoria)",
]


def conectar() -> psycopg.Connection:
    conn = psycopg.connect(config.DATABASE_URL, row_factory=dict_row, autocommit=True)
    for sql in _MIGRACOES:  # idempotente: atualiza bancos criados por versões anteriores
        conn.execute(sql)
    return conn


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


def criar_job(conn, audio_path: str, classificador: str, auditoria: str | None = None,
              pergunta_id: str | None = None) -> int:
    return conn.execute(
        "INSERT INTO jobs (audio_path, classificador, auditoria, pergunta_id) VALUES (%s, %s, %s, %s) RETURNING id",
        (audio_path, classificador, auditoria, pergunta_id),
    ).fetchone()["id"]


def jobs_da_auditoria(conn, auditoria: str) -> list[dict]:
    return conn.execute(
        "SELECT * FROM jobs WHERE auditoria = %s ORDER BY id", (auditoria,)
    ).fetchall()
