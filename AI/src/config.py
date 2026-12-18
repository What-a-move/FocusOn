from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv
from pydantic import AliasChoices, Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


AI_ROOT = Path(__file__).resolve().parents[1]

# Pydantic reads .env values for Settings, but LangSmith/LangChain read directly
# from os.environ. Loading here keeps local Streamlit/API runs consistent.
load_dotenv(AI_ROOT / ".env", override=False)


class Settings(BaseSettings):
    """Runtime configuration. Thresholds are experimental and environment-tunable."""

    model_config = SettingsConfigDict(
        env_file=AI_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        populate_by_name=True,
    )

    typesafe_api_key: SecretStr | None = None
    typesafe_default_model: str = Field(
        default="jev-latest",
        validation_alias=AliasChoices("TYPESAFE_MODEL", "TYPESAFE_DEFAULT_MODEL"),
    )
    typesafe_log_level: str = "warning"
    # Sending screen titles/body text to TypeSafe for task matching is controlled separately
    # from the goal-assistance key. On by team decision (2026-11-30); set false to keep screen
    # text on the server (DATA_PRIVACY.md).
    screen_jev_transfer_enabled: bool = True
    analysis_total_budget_seconds: float = Field(
        default=4.2,
        gt=0,
        le=30.0,
        validation_alias=AliasChoices(
            "AI_ANALYSIS_TOTAL_BUDGET_SECONDS",
            "ANALYSIS_TOTAL_BUDGET_SECONDS",
        ),
    )
    anthropic_api_key: SecretStr | None = Field(
        default=None,
        validation_alias=AliasChoices("ANTHROPIC_API_KEY", "CLAUDE_API_KEY", "anthropic_api_key"),
    )
    openai_api_key: SecretStr | None = Field(
        default=None,
        validation_alias=AliasChoices("OPENAI_API_KEY", "openai_api_key"),
    )
    llm_provider: str = Field(
        default="auto",
        validation_alias=AliasChoices("AI_LLM_PROVIDER", "GOAL_LLM_PROVIDER", "llm_provider"),
    )
    claude_model: str = "claude-haiku-4-5-20251001"
    openai_model: str = Field(
        default="gpt-4.1-mini",
        validation_alias=AliasChoices("OPENAI_GOAL_MODEL", "OPENAI_MODEL", "openai_model"),
    )
    claude_max_tokens: int = Field(default=1_200, ge=100, le=4_000)
    claude_question_parallelism: int = Field(default=2, ge=1, le=2)
    claude_question_deadline_seconds: float = Field(default=10.0, ge=10)

    goal_assistance_timeout_seconds: float = Field(default=10.0, gt=0)
    goal_assistance_max_retries: int = Field(default=2, ge=0, le=5)

    invalid_usable_max: float = Field(default=0.20, ge=0, le=1)
    unclear_term_min: float = Field(default=0.70, ge=0, le=1)
    multiple_goals_min: float = Field(default=0.70, ge=0, le=1)
    usable_confident_min: float = Field(default=0.60, ge=0, le=1)
    clear_specificity_min: float = Field(default=2.00, ge=0, le=3)
    suggestion_specificity_min: float = Field(default=1.00, ge=0, le=3)
    specificity_confidence_min: float = Field(default=0.45, ge=0, le=1)
    clear_ordinal_confidence_min: float = Field(default=0.20, ge=0, le=1)
    clear_ordinal_usable_min: float = Field(default=0.85, ge=0, le=1)
    generated_result_pass_min: float = Field(default=0.70, ge=0, le=1)

    goal_text_max_length: int = Field(default=200, ge=1)
    english_goals_100_enabled: bool = Field(
        default=False,
        validation_alias=AliasChoices(
            "FOCUSON_ENGLISH_GOALS_100_ENABLED",
            "ENGLISH_GOALS_100_ENABLED",
        ),
    )
    clarification_answer_max_length: int = Field(default=500, ge=1)
    clarification_answers_max_count: int = Field(default=20, ge=0)


@lru_cache
def get_settings() -> Settings:
    return Settings()
