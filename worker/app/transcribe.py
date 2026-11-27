"""Transcrição local com faster-whisper (CPU, int8)."""
import hashlib
import time
from pathlib import Path

from faster_whisper import WhisperModel

from . import config

_model: WhisperModel | None = None


def _get_model() -> WhisperModel:
    global _model
    if _model is None:
        print(f"[whisper] carregando modelo {config.WHISPER_MODEL} ({config.WHISPER_COMPUTE_TYPE})...")
        _model = WhisperModel(
            config.WHISPER_MODEL,
            device="cpu",
            compute_type=config.WHISPER_COMPUTE_TYPE,
        )
    return _model


def transcrever(audio_path: Path) -> tuple[str, float]:
    """Retorna (texto, segundos_gastos)."""
    inicio = time.perf_counter()
    segments, _info = _get_model().transcribe(
        str(audio_path),
        language=config.WHISPER_LANGUAGE,
        vad_filter=True,  # remove silêncios longos: mais rápido e menos alucinação
        beam_size=5,
    )
    texto = " ".join(seg.text.strip() for seg in segments).strip()
    return texto, time.perf_counter() - inicio


def transcrever_com_cache(audio_path: Path) -> tuple[str, float]:
    """Usado na avaliação: transcreve uma vez por arquivo/modelo e reaproveita."""
    chave = hashlib.sha1(f"{audio_path.resolve()}|{audio_path.stat().st_size}|{config.WHISPER_MODEL}".encode()).hexdigest()[:16]
    cache = config.CACHE_DIR / f"{audio_path.stem}.{chave}.txt"
    if cache.exists():
        return cache.read_text(encoding="utf-8"), 0.0
    texto, segundos = transcrever(audio_path)
    config.CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cache.write_text(texto, encoding="utf-8")
    return texto, segundos
