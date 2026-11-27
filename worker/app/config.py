import os
from pathlib import Path

DATA_DIR = Path(os.getenv("DATA_DIR", "/data"))
AUDIOS_DIR = DATA_DIR / "audios"
CACHE_DIR = DATA_DIR / "cache"
RESULTADOS_DIR = DATA_DIR / "resultados"
PERGUNTAS_PATH = DATA_DIR / "perguntas.json"
ESPERADO_PATH = DATA_DIR / "esperado.csv"

DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://poc:poc@localhost:5432/audio_poc")

WHISPER_MODEL = os.getenv("WHISPER_MODEL", "large-v3-turbo")
WHISPER_COMPUTE_TYPE = os.getenv("WHISPER_COMPUTE_TYPE", "int8")
WHISPER_LANGUAGE = os.getenv("WHISPER_LANGUAGE", "pt")

CLASSIFICADOR_PADRAO = os.getenv("CLASSIFICADOR_PADRAO", "claude")

CLAUDE_MODEL = os.getenv("CLAUDE_MODEL", "claude-haiku-5-5")
# Preço por 1M de tokens (API Anthropic) - usado só para estimar custo na avaliação.
CLAUDE_PRECO_ENTRADA = float(os.getenv("CLAUDE_PRECO_ENTRADA", "0.10"))
CLAUDE_PRECO_SAIDA = float(os.getenv("CLAUDE_PRECO_SAIDA", "0.50"))

OLLAMA_URL = os.getenv("OLLAMA_URL", "http://localhost:11434")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "qwen3:8b")
OLLAMA_THINK = os.getenv("OLLAMA_THINK", "").strip().lower()  # "", "true" ou "false"
