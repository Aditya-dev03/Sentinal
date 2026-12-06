from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

_ROOT_ENV = Path(__file__).resolve().parents[3] / ".env"
_BACKEND_ENV = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(_ROOT_ENV), str(_BACKEND_ENV), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "Sentinel AI"
    APP_VERSION: str = "2.2.0"
    APP_ENV: str = "development"

    DATABASE_URL: str = "sqlite+aiosqlite:///./sentinel_ai.db"

    # Active LLM Provider ("gemini" | "openai" | "deterministic_fallback")
    LLM_PROVIDER: str = "gemini"

    # Google Gemini Free-Tier Provider Settings (Default)
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.5-flash-lite"
    GEMINI_TIMEOUT_SECONDS: float = 30.0
    GEMINI_MAX_RETRIES: int = 2
    GEMINI_MAX_CONCURRENCY: int = 2
    GEMINI_MAX_EVAL_REQUESTS_PER_RUN: int = 50

    # Optional OpenAI Provider Settings (Retained)
    OPENAI_API_KEY: str = ""
    OPENAI_MODEL: str = "gpt-5.4-mini"
    OPENAI_TIMEOUT_SECONDS: float = 30.0
    OPENAI_MAX_RETRIES: int = 2
    OPENAI_MAX_CONCURRENCY: int = 5

    # Cost, Caching & Rate-Limit Management
    OPENAI_MAX_EVAL_REQUESTS_PER_RUN: int = 500
    OPENAI_MAX_ESTIMATED_COST_USD: float = 5.00
    OPENAI_INPUT_COST_PER_1M_USD: float = 0.25
    OPENAI_OUTPUT_COST_PER_1M_USD: float = 1.50
    SEMANTIC_CACHE_ENABLED: bool = True
    ADAPTIVE_SEMANTIC_ROUTING: bool = True

    # Optional Embeddings & Audio Transcription
    ENABLE_OPENAI_EMBEDDINGS: bool = False
    OPENAI_EMBEDDING_MODEL: str = "text-embedding-3-small"
    ENABLE_OPENAI_TRANSCRIPTION: bool = False
    OPENAI_TRANSCRIPTION_MODEL: str = "gpt-4o-mini-transcribe"

    MAX_BATCH_WORKERS: int = 8
    MAX_UPLOAD_BYTES: int = 10 * 1024 * 1024  # 10 MB

    # Authenticated Server-to-Server Integration Key for trusted external voice events
    INTEGRATION_API_KEY: str = "sentinel-dev-integration-key"

    POLICIES_DIR: str = str(Path(__file__).resolve().parents[3] / "policies")


settings = Settings()
