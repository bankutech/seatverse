from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DEV_SECRET = "dev-only-secret-change-me-before-production-0123456789"


class Settings(BaseSettings):
    """Runtime configuration. All secrets come from environment variables or backend/.env."""

    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    environment: str = "development"
    database_url: str = "postgresql+pg8000://seatverse@127.0.0.1:5433/seatverse"
    jwt_secret: str = DEFAULT_DEV_SECRET
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 12 * 60
    reservation_ttl_seconds: int = 8 * 60
    max_seats_per_booking: int = 10
    cors_origins: str = "http://127.0.0.1:5173,http://localhost:5173"
    payment_provider: str = "demo"
    payment_webhook_secret: str = ""
    rate_limit_enabled: bool = True
    trust_proxy_headers: bool = False
    auth_rate_limit_per_minute: int = 20
    account_login_limit_per_minute: int = 10
    booking_rate_limit_per_minute: int = 60
    auth_cookie_name: str = "sv_access_token"
    demo_users_enabled: bool = True
    static_dir: str = ""
    max_body_bytes: int = 1_000_000
    log_level: str = "INFO"

    @field_validator("environment")
    @classmethod
    def _known_environment(cls, value: str) -> str:
        allowed = {"development", "test", "production"}
        if value not in allowed:
            raise ValueError(f"environment must be one of {sorted(allowed)}")
        return value

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    def demo_identity_blocked(self, email: str) -> bool:
        if self.demo_users_enabled and not self.is_production:
            return False
        return email.strip().lower() in {"demo@seatverse.dev", "organizer@seatverse.dev", "admin@seatverse.dev"}

    def validate_for_runtime(self) -> None:
        if self.is_production:
            lowered = self.jwt_secret.lower()
            if (
                self.jwt_secret == DEFAULT_DEV_SECRET
                or len(self.jwt_secret) < 32
                or "dev-only" in lowered
                or "change-me" in lowered
            ):
                raise RuntimeError(
                    "JWT_SECRET must be set to a unique value of at least 32 characters in production."
                )
            if self.payment_provider == "demo":
                raise RuntimeError("PAYMENT_PROVIDER=demo is not allowed in production.")
            if "*" in self.cors_origin_list:
                raise RuntimeError("CORS_ORIGINS cannot contain '*' when credentials are enabled in production.")
            raise RuntimeError("PAYMENT_PROVIDER has no implemented production gateway. Production checkout must remain disabled until a verified provider is configured.")
        if not self.auth_cookie_name.strip():
            raise RuntimeError("AUTH_COOKIE_NAME must not be empty.")
        if self.reservation_ttl_seconds < 30:
            raise RuntimeError("RESERVATION_TTL_SECONDS must be at least 30.")


@lru_cache
def get_settings() -> Settings:
    return Settings()


def reset_settings_cache() -> None:
    get_settings.cache_clear()
