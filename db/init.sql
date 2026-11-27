-- pgvector fica habilitado para uma futura etapa de pré-filtro por embeddings.
CREATE EXTENSION IF NOT EXISTS vector;

-- Tabela de jobs: também funciona como fila (SELECT ... FOR UPDATE SKIP LOCKED).
-- Cada job = um áudio = um item do questionário, dentro de uma auditoria.
CREATE TABLE IF NOT EXISTS jobs (
    id             BIGSERIAL PRIMARY KEY,
    audio_path     TEXT        NOT NULL,                  -- caminho relativo a /data/audios
    auditoria      TEXT,                                  -- agrupa os áudios de uma mesma auditoria
    pergunta_id    TEXT,                                  -- item informado pelo app (opcional: sem ele a IA identifica)
    classificador  TEXT        NOT NULL DEFAULT 'claude', -- 'claude' | 'ollama'
    status         TEXT        NOT NULL DEFAULT 'pendente', -- pendente | processando | concluido | erro
    transcricao    TEXT,
    resultado      JSONB,
    erro           TEXT,
    duracao_seg    NUMERIC(10,2),
    criado_em      TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Bancos criados antes desta versão: adiciona as colunas novas.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS auditoria TEXT;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS pergunta_id TEXT;

CREATE INDEX IF NOT EXISTS ix_jobs_pendentes ON jobs (id) WHERE status = 'pendente';
CREATE INDEX IF NOT EXISTS ix_jobs_auditoria ON jobs (auditoria);
