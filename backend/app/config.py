from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str
    direct_url: str

    supabase_url: str
    supabase_secret_key: str
    supabase_bucket: str = "documents"

    cors_origins: str = "http://localhost:5173"
    max_upload_mb: int = 20
    max_pages: int = 600
    page_count_warning_threshold: int = 150

    chunk_size: int = 1000
    chunk_overlap: int = 200
    embedding_model: str = "BAAI/bge-small-en-v1.5"
    embedding_query_prefix: str = "Represent this sentence for searching relevant passages: "
    embedding_batch_size: int = 32

    retrieval_top_k_small: int = 5
    retrieval_top_k_large: int = 10
    retrieval_top_k_chunk_threshold: int = 200

    max_summary_chunks: int = 400

    # Processing time scales with page count: estimate = page_count * seconds_per_page.
    # The watchdog's actual cutoff is that estimate with a safety margin, floored at
    # processing_timeout_base_minutes so small documents still get a sane minimum.
    seconds_per_page_estimate: float = 2.0
    processing_timeout_base_minutes: int = 5
    processing_timeout_safety_multiplier: float = 3.0

    # Anonymous (session-scoped) documents are temporary by design: swept
    # away once idle or simply old, regardless of idleness.
    anonymous_sweep_interval_minutes: int = 15
    anonymous_idle_minutes: int = 30
    anonymous_max_age_hours: int = 2

    # Per-caller daily rate limits. Anonymous callers get a lower ceiling
    # since they're keyed by IP rather than a verified identity.
    max_queries_per_day_signed_in: int = 50
    max_summaries_per_day_signed_in: int = 3
    max_queries_per_day_anonymous: int = 10
    max_summaries_per_day_anonymous: int = 1
    # Global backstop across every caller combined, so no amount of
    # individually-within-limit traffic can exhaust the LLM provider's own
    # quota for the day. Deliberately env-configurable, unlike the per-caller
    # numbers above, since the right value depends on the provider plan.
    global_daily_query_limit: int = 2000
    global_daily_summary_limit: int = 200

    llm_provider: str = "gemini"
    gemini_api_key: str
    gemini_model: str = "gemini-flash-latest"
    groq_api_key: str
    groq_model: str = "llama-3.3-70b-versatile"

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024


settings = Settings()
