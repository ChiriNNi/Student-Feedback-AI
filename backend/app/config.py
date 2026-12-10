import os


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, default))
    except ValueError:
        return default


def _database_url() -> str:
    url = os.getenv("DATABASE_URL", "postgresql+psycopg://pulse:pulse@db:5432/pulse").strip()
    # Hosted PostgreSQL (Neon, Render, Supabase) hands out postgres:// or postgresql://
    # URLs; SQLAlchemy needs the psycopg 3 driver named explicitly.
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


class Settings:
    database_url = _database_url()
    jwt_secret = os.getenv("JWT_SECRET", "change-me-in-production")
    jwt_hours = _int("JWT_HOURS", 8)
    jwt_remember_hours = _int("JWT_REMEMBER_HOURS", 24 * 7)

    max_login_attempts = _int("MAX_LOGIN_ATTEMPTS", 5)
    lock_seconds = _int("LOCK_SECONDS", 60)

    # Alert when the share of negative feedback grows by this many percentage points
    alert_threshold_pp = _int("ALERT_THRESHOLD_PP", 12)
    alert_min_feedback = _int("ALERT_MIN_FEEDBACK", 8)

    seed_demo_data = os.getenv("SEED_DEMO_DATA", "true").lower() in ("1", "true", "yes")
    demo_password = os.getenv("DEMO_PASSWORD", "Pulse#2026")

    # Optional: LLM summaries via the Claude API. Empty key = local summarizer only.
    anthropic_api_key = os.getenv("ANTHROPIC_API_KEY", "").strip()
    llm_model = os.getenv("LLM_MODEL", "claude-opus-5-5")

    cors_origins = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:8080").split(",") if o.strip()]

    # A public deployment (Render sets RENDER; other hosts can set PUBLIC_DEPLOYMENT=true)
    # must not run with the secrets that are published in this repository.
    public_deployment = bool(os.getenv("RENDER")) or os.getenv("PUBLIC_DEPLOYMENT", "").lower() in ("1", "true", "yes")

    db_pool_size = _int("DB_POOL_SIZE", 10)
    db_max_overflow = _int("DB_MAX_OVERFLOW", 20)


PUBLISHED_DEFAULTS = {"", "Pulse#2026", "change-me-in-production"}


def check_public_settings(s: "Settings") -> None:
    """Refuse to start a public deployment with an empty or repository-published secret."""
    if not s.public_deployment:
        return
    problems = []
    if s.jwt_secret.strip() in PUBLISHED_DEFAULTS:
        problems.append("JWT_SECRET")
    if s.seed_demo_data and s.demo_password.strip() in PUBLISHED_DEFAULTS:
        problems.append("DEMO_PASSWORD")
    if problems:
        raise RuntimeError(
            f"Public deployment: set {' and '.join(problems)} to a private value "
            "(the defaults are published in the repository).")


settings = Settings()
