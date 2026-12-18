from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """All settings come from environment variables or backend/.env."""

    model_config = SettingsConfigDict(env_file=".env", case_sensitive=True, extra="ignore")

    PROJECT_NAME: str = "NexusAgent"
    API_V1_STR: str = "/api/v1"

    # State and live updates. If Redis can't be reached the app falls back to
    # in-memory state (fine for one server process; lost on restart).
    REDIS_URL: str = "redis://redis:6379"

    # Google Gemini. Without a key people can still chat and run code with /run.
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.8-flash"
    GEMINI_FALLBACKS: str = "gemini-3.5-flash,gemini-3.1-flash-lite"
    # Let the Researcher search the web through Gemini's Google Search grounding.
    RESEARCH_WITH_SEARCH: bool = True

    # Code execution. SANDBOX_URL points at the isolated sandbox container.
    # Leave it empty to run code in a local, resource-limited subprocess (development only).
    SANDBOX_URL: str = ""
    SANDBOX_TIMEOUT_SECONDS: int = 20
    SANDBOX_ENABLED: bool = True

    # Comma-separated origins allowed to call the API (the web app's address).
    ALLOWED_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000"

    MAX_PLAN_STEPS: int = 5
    MAX_CODE_ATTEMPTS: int = 3
    RUNS_PER_HOUR_PER_WORKSPACE: int = 30

    @property
    def gemini_models(self) -> list[str]:
        return [self.GEMINI_MODEL] + [m.strip() for m in self.GEMINI_FALLBACKS.split(",") if m.strip()]

    @property
    def allowed_origins(self) -> list[str]:
        return [o.strip() for o in self.ALLOWED_ORIGINS.split(",") if o.strip()]


settings = Settings()
