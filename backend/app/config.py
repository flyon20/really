from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[2] / ".env", extra="ignore"
    )

    database_url: str = "mysql+pymysql://warehouse@127.0.0.1:13306/warehouse_flow"
    redis_url: str = "redis://127.0.0.1:16379/0"
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]
    cache_ttl: int = 300


settings = Settings()
