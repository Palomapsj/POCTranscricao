-- pgvector fica habilitado para a etapa de pré-filtro por embeddings (próxima fase).
CREATE EXTENSION IF NOT EXISTS vector;

-- Tabela de jobs: também funciona como fila (SELECT ... FOR UPDATE SKIP LOCKED).
CREATE TABLE IF NOT EXISTS jobs (
    id             BIGSERIAL PRIMARY KEY,
    audio_path     TEXT        NOT NULL,             -- caminho relativo a /data/audios
    classificador  TEXT        NOT NULL DEFAULT 'claude',  -- 'claude' | 'ollama'
    status         TEXT        NOT NULL DEFAULT 'pendente', -- pendente | processando | concluido | erro
    transcricao    TEXT,
    resultado      JSONB,
    erro           TEXT,
    duracao_seg    NUMERIC(10,2),
    criado_em      TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_jobs_pendentes ON jobs (id) WHERE status = 'pendente';
