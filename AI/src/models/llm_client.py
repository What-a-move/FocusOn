from __future__ import annotations

import asyncio
import re
from types import SimpleNamespace
from typing import Any, Callable, Protocol, TypeVar
from unicodedata import name

from anthropic import (
    APIConnectionError,
    APIStatusError,
    APIResponseValidationError,
    AsyncAnthropic,
    AuthenticationError,
    BadRequestError,
    NotFoundError,
    PermissionDeniedError,
)
from openai import (
    APIConnectionError as OpenAIAPIConnectionError,
    APIStatusError as OpenAIAPIStatusError,
    APITimeoutError as OpenAIAPITimeoutError,
    AsyncOpenAI,
    AuthenticationError as OpenAIAuthenticationError,
    BadRequestError as OpenAIBadRequestError,
    ContentFilterFinishReasonError as OpenAIContentFilterFinishReasonError,
    LengthFinishReasonError as OpenAILengthFinishReasonError,
    NotFoundError as OpenAINotFoundError,
    PermissionDeniedError as OpenAIPermissionDeniedError,
)
from pydantic import BaseModel, ValidationError
from pydantic_core import from_json

from src.api.schemas import (
    ClarityStatus,
    ClarificationQuestion,
    GoalClarifyRequest,
    GoalProfileDraft,
    GoalQuestionOption,
    RecommendedGoal,
    RecommendedGoalBatch,
    RecommendedGoalDrafts,
)
from src.config import Settings
from src.models.errors import (
    InvalidModelResponseError,
    ModelConfigurationError,
    ModelUnavailableError,
)
from src.prompts.goal_prompt import (
    HANGUL,
    SYSTEM_PROMPT,
    GoalLanguage,
    candidate_prompt,
    goal_language,
    goal_title_length_requirement,
    goal_title_max_length,
    preservable_user_goal_text,
    profile_prompt,
    question_prompt,
    repair_prompt,
)


class GoalGenerationClient(Protocol):
    async def generate_candidates(
        self, request: GoalClarifyRequest, status: ClarityStatus
    ) -> RecommendedGoalBatch | RecommendedGoalDrafts: ...

    async def generate_question(
        self,
        request: GoalClarifyRequest,
        status: ClarityStatus,
        on_partial: Callable[[str], None] | None = None,
    ) -> ClarificationQuestion: ...

    async def generate_profile(self, request: GoalClarifyRequest) -> GoalProfileDraft: ...

    async def repair_candidate(
        self,
        request: GoalClarifyRequest,
        candidate: RecommendedGoal,
        failed_checks: list[str],
        existing_titles: list[str] | None = None,
    ) -> RecommendedGoal: ...

    async def repair_profile(
        self,
        request: GoalClarifyRequest,
        profile: GoalProfileDraft,
        failed_checks: list[str],
    ) -> GoalProfileDraft: ...


_FORBIDDEN_CHOICE_REF = re.compile(
    r"(?:다음\s*중|아래\s*중|아래에서|아래\s*보기|선택지|보기\s*중|골라\s*주세요)"
)
_ENGLISH_CHOICE_REF = re.compile(
    r"\b(?:which of the following|"
    r"(?:choose|select|pick) from (?:the )?(?:following|options|choices|list|below|above)|"
    r"(?:options|choices) (?:below|above)|the following (?:options|choices))\b",
    re.IGNORECASE,
)
_HAPSYOCHE_SUFFIX = re.compile(r"([가-힣])(?:니다|니까)(?:[.?!\s]|$)")
_BIEUP_JONGSEONG_INDEX = 17
_ASCII_TECH_TERM = re.compile(
    r"^[A-Za-z0-9][A-Za-z0-9.+#/_:-]*(?:\s+[A-Za-z0-9][A-Za-z0-9.+#/_:-]*){0,3}$"
)
_HAS_SUPPORTED_LETTER = re.compile(r"[A-Za-z\uac00-\ud7a3]")


def _has_formal_hapsyoche(text: str) -> bool:
    return any(
        (ord(match.group(1)) - 0xAC00) % 28 == _BIEUP_JONGSEONG_INDEX
        for match in _HAPSYOCHE_SUFFIX.finditer(text)
    )


def _validate_question_text(text: str) -> None:
    if _FORBIDDEN_CHOICE_REF.search(text) or _ENGLISH_CHOICE_REF.search(text):
        raise ValueError("Question text must not reference hidden choice options")
    if _has_formal_hapsyoche(text):
        raise ValueError("Question text must use haeyoche instead of formal hapsyoche")


def _validate_goal_title(
    title: str,
    language: GoalLanguage = "Korean",
    *,
    english_100_enabled: bool = True,
) -> str:
    normalized = title.strip()
    max_length = goal_title_max_length(language, english_100_enabled=english_100_enabled)
    if (
        not normalized
        or len(normalized) > max_length
        or sum(not char.isspace() for char in normalized) < 2
        or any(char in "\r\n\t" for char in normalized)
    ):
        raise ValueError("Generated goal title is outside the supported length")
    return normalized


def _has_only_latin_letters(value: str) -> bool:
    letters = [char for char in value if char.isalpha()]
    return bool(letters) and all("LATIN" in name(char, "") for char in letters)


def _validate_language(
    language: GoalLanguage, prose: tuple[str, ...], terms: tuple[str, ...] = ()
) -> None:
    if language == "English":
        if any(not _has_only_latin_letters(value) for value in (*prose, *terms)):
            raise ValueError("Generated text must be in English")
        return

    if any(not _HAS_SUPPORTED_LETTER.search(value) for value in (*prose, *terms)):
        raise ValueError("Generated text must contain Korean or English letters")
    if any(not HANGUL.search(value) for value in prose):
        raise ValueError("Korean output must write explanations and sentences in Korean")
    for value in terms:
        if not HANGUL.search(value) and not _ASCII_TECH_TERM.fullmatch(value.strip()):
            raise ValueError("Korean profile topics must localize long descriptions into Korean")


def _validate_candidate(
    candidate: RecommendedGoal,
    language: GoalLanguage,
    *,
    english_100_enabled: bool = False,
) -> RecommendedGoal:
    title = _validate_goal_title(
        candidate.title, language, english_100_enabled=english_100_enabled
    )
    _validate_language(language, (title, candidate.reason))
    if language == "Korean" and (
        _has_formal_hapsyoche(title) or _has_formal_hapsyoche(candidate.reason)
    ):
        raise ValueError("Candidate text must use haeyoche instead of formal hapsyoche")
    return candidate.model_copy(update={"title": title}) if title != candidate.title else candidate


SchemaT = TypeVar("SchemaT", bound=BaseModel)


class ClaudeGoalGenerationClient:
    """Claude adapter restricted to schema-bound natural-language generation."""

    _english_goals_100_enabled: bool = False

    def __init__(
        self,
        settings: Settings,
        *,
        wait_for_fallback_deadline: bool = True,
    ) -> None:
        self._question_parallelism = settings.claude_question_parallelism
        self._question_deadline_seconds = settings.claude_question_deadline_seconds
        self._wait_for_fallback_deadline = wait_for_fallback_deadline
        self._english_goals_100_enabled = settings.english_goals_100_enabled
        self._max_tokens = settings.claude_max_tokens

        openai_key = (
            settings.openai_api_key.get_secret_value().strip()
            if getattr(settings, "openai_api_key", None)
            else ""
        )
        anthropic_key = (
            settings.anthropic_api_key.get_secret_value().strip()
            if settings.anthropic_api_key
            else ""
        )
        mode = getattr(settings, "llm_provider", "auto").strip().lower()
        if mode == "openai" or (mode != "anthropic" and openai_key):
            self._provider = "openai"
            self._model = getattr(settings, "openai_model", "gpt-4.1-mini")
            self._client: Any = (
                AsyncOpenAI(
                    api_key=openai_key,
                    timeout=settings.goal_assistance_timeout_seconds,
                    max_retries=settings.goal_assistance_max_retries,
                )
                if openai_key
                else None
            )
        else:
            self._provider = "anthropic"
            self._model = settings.claude_model
            self._client = (
                AsyncAnthropic(
                    api_key=anthropic_key,
                    timeout=settings.goal_assistance_timeout_seconds,
                    max_retries=settings.goal_assistance_max_retries,
                )
                if anthropic_key
                else None
            )

    async def aclose(self) -> None:
        if self._client is not None:
            await self._client.close()
            self._client = None

    @staticmethod
    def _validated_output(
        response: Any,
        schema: type[SchemaT],
        language: GoalLanguage,
        *,
        request: GoalClarifyRequest | None = None,
        english_100_enabled: bool = False,
    ) -> SchemaT:
        # Refusals and truncated JSON must never reach the workflow as valid drafts.
        if response.stop_reason != "end_turn" or response.parsed_output is None:
            raise ValueError("Incomplete structured response")
        validated = schema.model_validate(response.parsed_output)
        if isinstance(validated, ClarificationQuestion):
            _validate_question_text(validated.text)
            _validate_language(
                language, (validated.text, *(option.label for option in validated.options))
            )
            if language == "Korean" and any(_has_formal_hapsyoche(option.label) for option in validated.options):
                raise ValueError("Question options must use haeyoche instead of formal hapsyoche")
        elif isinstance(validated, RecommendedGoalDrafts):
            validated = validated.model_copy(
                update={
                    "goals": [
                        _validate_candidate(
                            goal, language, english_100_enabled=english_100_enabled
                        )
                        for goal in validated.goals
                    ]
                }
            )
        elif isinstance(validated, RecommendedGoal):
            validated = _validate_candidate(
                validated, language, english_100_enabled=english_100_enabled
            )
        elif isinstance(validated, GoalProfileDraft):
            updates: dict[str, Any] = {}
            direct_goal = False
            if request is not None:
                updates["original_text"] = request.original_text
                confirmed = preservable_user_goal_text(
                    request, language, english_100_enabled=english_100_enabled
                )
                if confirmed is not None:
                    updates["interpreted_goal"] = confirmed
                    direct_goal = True
            if updates:
                validated = validated.model_copy(update=updates)
            title = _validate_goal_title(
                validated.interpreted_goal,
                language,
                english_100_enabled=english_100_enabled or direct_goal,
            )
            if title != validated.interpreted_goal:
                validated = validated.model_copy(update={"interpreted_goal": title})
            prose = (
                tuple(validated.expected_activities)
                if direct_goal
                else (validated.interpreted_goal, *validated.expected_activities)
            )
            _validate_language(
                language,
                prose,
                (
                    validated.main_topic,
                    *validated.core_topics,
                    *validated.supporting_topics,
                ),
            )
        return validated

    @staticmethod
    def _provider_error(exc: Exception) -> Exception:
        # Do not expose provider bodies (which can contain input text or credentials).
        if isinstance(
            exc,
            (
                AuthenticationError,
                PermissionDeniedError,
                BadRequestError,
                NotFoundError,
                OpenAIAuthenticationError,
                OpenAIPermissionDeniedError,
                OpenAIBadRequestError,
                OpenAINotFoundError,
            ),
        ):
            return ModelConfigurationError(
                "LLM API Key·잔액 또는 문장 생성 모델 설정을 확인해 주세요."
            )
        if isinstance(exc, (APIStatusError, OpenAIAPIStatusError)) and exc.status_code == 402:
            return ModelConfigurationError("LLM 사용 가능 잔액 또는 결제 설정을 확인해 주세요.")
        return ModelUnavailableError("LLM 생성 서비스를 일시적으로 사용할 수 없습니다.")

    async def _call_provider_parse(
        self,
        schema: type[SchemaT],
        messages: list[dict[str, str]],
    ) -> Any:
        provider = getattr(self, "_provider", "anthropic")
        if provider == "openai":
            try:
                completion = await self._client.chat.completions.parse(
                    model=self._model,
                    max_completion_tokens=self._max_tokens,
                    messages=[{"role": "system", "content": SYSTEM_PROMPT}, *messages],
                    response_format=schema,
                )
            except (
                OpenAILengthFinishReasonError,
                OpenAIContentFilterFinishReasonError,
            ) as exc:
                raise ValueError("OpenAI structured output incomplete or filtered") from exc
            choice = completion.choices[0]
            message = choice.message
            finish_reason = getattr(choice, "finish_reason", "stop")
            if getattr(message, "refusal", None) or getattr(message, "parsed", None) is None:
                raise ValueError("OpenAI structured output missing or refused")
            stop_reason = "max_tokens" if finish_reason == "length" else "end_turn"
            return SimpleNamespace(stop_reason=stop_reason, parsed_output=message.parsed)
        return await self._client.messages.parse(
            model=self._model,
            max_tokens=self._max_tokens,
            system=SYSTEM_PROMPT,
            messages=messages,
            output_format=schema,
        )

    async def _generate(
        self,
        schema: type[SchemaT],
        prompt: str,
        language: GoalLanguage = "Korean",
        *,
        request: GoalClarifyRequest | None = None,
    ) -> SchemaT:
        if self._client is None:
            raise ModelConfigurationError("LLM API Key 설정을 확인해 주세요.")
        messages = [{"role": "user", "content": prompt}]
        last_schema_error: Exception | None = None
        for attempt in range(2):
            try:
                result = await self._call_provider_parse(schema, messages)
                return self._validated_output(
                    result,
                    schema,
                    language,
                    request=request,
                    english_100_enabled=getattr(self, "_english_goals_100_enabled", False),
                )
            except (ValidationError, TypeError, ValueError, APIResponseValidationError) as exc:
                last_schema_error = exc
                if attempt == 0:
                    repair_instruction = (
                        "The previous result failed validation. Return only the requested "
                        f"schema with all generated natural-language fields in {language}."
                    )
                    if language == "Korean":
                        repair_instruction += " Use polite haeyoche (~해요, ~나요?) and never hapsyoche."
                    if schema is ClarificationQuestion:
                        repair_instruction += " Write one standalone question without referencing options."
                    else:
                        length_req = goal_title_length_requirement(
                            language,
                            english_100_enabled=getattr(
                                self, "_english_goals_100_enabled", False
                            ),
                        )
                        repair_instruction += f" {length_req}"
                    if schema is RecommendedGoalDrafts:
                        repair_instruction += " Make all candidate titles distinct."
                    messages = [
                        *messages,
                        {
                            "role": "user",
                            "content": repair_instruction,
                        },
                    ]
                    continue
            except (
                APIStatusError,
                APIConnectionError,
                OpenAIAPIStatusError,
                OpenAIAPIConnectionError,
                OpenAIAPITimeoutError,
                TimeoutError,
                ConnectionError,
            ) as exc:
                raise self._provider_error(exc) from exc
            except Exception as exc:
                raise ModelUnavailableError("LLM 생성 서비스를 사용할 수 없습니다.") from exc
        raise InvalidModelResponseError(
            "LLM 구조화 응답을 확인하지 못했습니다."
        ) from last_schema_error

    async def generate_candidates(
        self, request: GoalClarifyRequest, status: ClarityStatus
    ) -> RecommendedGoalDrafts:
        # Duplicate titles are removed by the workflow; rejecting them here turned a
        # recoverable duplicate into a schema retry and then a 502.
        return await self._generate(
            RecommendedGoalDrafts,
            candidate_prompt(
                request,
                status,
                english_100_enabled=getattr(self, "_english_goals_100_enabled", False),
            ),
            goal_language(request),
            request=request,
        )

    async def _stream_question(
        self,
        prompt: str,
        on_partial: Callable[[str], None],
        language: GoalLanguage = "Korean",
        *,
        request: GoalClarifyRequest | None = None,
    ) -> ClarificationQuestion:
        if self._client is None:
            raise ModelConfigurationError("LLM API Key 설정을 확인해 주세요.")
        if getattr(self, "_provider", "anthropic") == "openai":
            question = await self._generate(
                ClarificationQuestion, prompt, language, request=request
            )
            on_partial(question.text)
            return question
        raw_text = ""
        last_preview = ""
        try:
            async with self._client.messages.stream(
                model=self._model,
                max_tokens=self._max_tokens,
                system=SYSTEM_PROMPT,
                messages=[{"role": "user", "content": prompt}],
                output_format=ClarificationQuestion,
            ) as stream:
                async for event in stream:
                    if event.type != "content_block_delta" or event.delta.type != "text_delta":
                        continue
                    raw_text += event.delta.text
                    try:
                        partial = from_json(raw_text, allow_partial="trailing-strings")
                    except ValueError:
                        continue
                    preview = partial.get("text") if isinstance(partial, dict) else None
                    if (
                        isinstance(preview, str)
                        and preview
                        and preview != last_preview
                        and (
                            (language == "Korean" and bool(HANGUL.search(preview)))
                            or (
                                language == "English"
                                and _has_only_latin_letters(preview)
                            )
                        )
                    ):
                        on_partial(preview)
                        last_preview = preview
                response = await stream.get_final_message()
            return self._validated_output(
                response, ClarificationQuestion, language, request=request
            )
        except (ValidationError, TypeError, ValueError, AttributeError, APIResponseValidationError) as exc:
            raise InvalidModelResponseError(
                "Claude 구조화 응답을 확인하지 못했습니다."
            ) from exc
        except (APIStatusError, APIConnectionError, TimeoutError, ConnectionError) as exc:
            raise self._provider_error(exc) from exc
        except Exception as exc:
            raise ModelUnavailableError(
                "Claude 생성 서비스를 사용할 수 없습니다."
            ) from exc

    @staticmethod
    def _fallback_question(
        request: GoalClarifyRequest, status: ClarityStatus
    ) -> ClarificationQuestion:
        english = goal_language(request) == "English"
        if status is ClarityStatus.UNRECOGNIZED_TERM:
            if english:
                questions = [
                    "What does the term in your goal mean?",
                    "How would you explain that term?",
                ]
                options = [
                    GoalQuestionOption(id="technology", label="Technology or tool"),
                    GoalQuestionOption(id="activity", label="Learning activity"),
                ]
                default_text = "Could you explain what the term in your goal means?"
            else:
                questions = [
                    "목표에서 사용한 표현은 어떤 뜻인가요?",
                    "확인이 필요한 표현을 풀어서 적어주실 수 있나요?",
                ]
                options = [
                    GoalQuestionOption(id="technology", label="기술·도구 이름"),
                    GoalQuestionOption(id="activity", label="학습 활동"),
                ]
                default_text = "목표에서 사용한 표현을 한 문장으로 설명해주실 수 있나요?"
        else:
            if english:
                questions = [
                    "What specific topic or activity do you want to work on?",
                    "Which part of this goal do you want to focus on first?",
                ]
                options = [
                    GoalQuestionOption(id="concept", label="Concept study"),
                    GoalQuestionOption(id="implementation", label="Hands-on practice"),
                ]
                default_text = "What topic or activity do you want to focus on in one sentence?"
            else:
                questions = [
                    "이 목표에서 무엇을 해보고 싶나요?",
                    "어떤 학습 활동에 집중하고 싶나요?",
                ]
                options = [
                    GoalQuestionOption(id="concept", label="개념 학습"),
                    GoalQuestionOption(id="implementation", label="직접 구현"),
                ]
                default_text = "학습할 대상이나 활동을 한 문장으로 적어주실 수 있나요?"
        previous = {
            " ".join(answer.question.casefold().split())
            for answer in request.clarification_answers
        }
        text = next(
            (item for item in questions if " ".join(item.casefold().split()) not in previous),
            default_text,
        )
        return ClarificationQuestion(
            id=f"fallback-{len(request.clarification_answers) + 1}",
            text=text,
            options=options,
            allow_custom_answer=True,
        )

    async def generate_question(
        self,
        request: GoalClarifyRequest,
        status: ClarityStatus,
        on_partial: Callable[[str], None] | None = None,
    ) -> ClarificationQuestion:
        if self._client is None:
            raise ModelConfigurationError("LLM API Key 설정을 확인해 주세요.")

        prompt = question_prompt(request, status)
        language = goal_language(request)
        previous_questions = {
            " ".join(answer.question.casefold().split())
            for answer in request.clarification_answers
        }
        parallelism = (
            1
            if getattr(self, "_provider", "anthropic") == "openai" and on_partial is None
            else self._question_parallelism
        )
        tasks = {
            asyncio.create_task(
                self._stream_question(prompt, on_partial, language)
                if on_partial is not None and index == 0
                else self._generate(ClarificationQuestion, prompt, language)
            )
            for index in range(parallelism)
        }
        all_tasks = tasks.copy()
        errors: list[Exception] = []
        repeated_question = False
        loop = asyncio.get_running_loop()
        fallback_at = loop.time() + self._question_deadline_seconds
        try:
            async with asyncio.timeout_at(fallback_at):
                while tasks:
                    completed, remaining = await asyncio.wait(
                        tasks, return_when=asyncio.FIRST_COMPLETED
                    )
                    for task in completed:
                        try:
                            question = task.result()
                        except Exception as exc:
                            errors.append(exc)
                            continue
                        if " ".join(question.text.casefold().split()) in previous_questions:
                            repeated_question = True
                            continue
                        return question
                    tasks = remaining
                configuration_error = next(
                    (error for error in errors if isinstance(error, ModelConfigurationError)),
                    None,
                )
                if configuration_error is not None:
                    raise configuration_error
                if repeated_question or (
                    errors
                    and all(
                        isinstance(error, (ModelUnavailableError, InvalidModelResponseError))
                        for error in errors
                    )
                ):
                    if getattr(self, "_wait_for_fallback_deadline", True):
                        # Streamlit UI rule: failed model attempts must not show a rule-based question early.
                        await asyncio.sleep(max(0.0, fallback_at - loop.time()))
                    return self._fallback_question(request, status)
                assert errors
                raise errors[0]
        except TimeoutError:
            configuration_error = next(
                (error for error in errors if isinstance(error, ModelConfigurationError)),
                None,
            )
            if configuration_error is not None:
                raise configuration_error
            return self._fallback_question(request, status)
        finally:
            for task in all_tasks:
                task.cancel()
            await asyncio.gather(*all_tasks, return_exceptions=True)

    async def generate_profile(self, request: GoalClarifyRequest) -> GoalProfileDraft:
        return await self._generate(
            GoalProfileDraft,
            profile_prompt(
                request,
                english_100_enabled=getattr(self, "_english_goals_100_enabled", False),
            ),
            goal_language(request),
            request=request,
        )

    async def repair_candidate(
        self,
        request: GoalClarifyRequest,
        candidate: RecommendedGoal,
        failed_checks: list[str],
        existing_titles: list[str] | None = None,
    ) -> RecommendedGoal:
        return await self._generate(
            RecommendedGoal,
            repair_prompt(
                request,
                "recommended_goal",
                candidate.model_dump(mode="json", by_alias=True),
                failed_checks,
                existing_titles=existing_titles,
                english_100_enabled=getattr(self, "_english_goals_100_enabled", False),
            ),
            goal_language(request),
            request=request,
        )

    async def repair_profile(
        self,
        request: GoalClarifyRequest,
        profile: GoalProfileDraft,
        failed_checks: list[str],
    ) -> GoalProfileDraft:
        return await self._generate(
            GoalProfileDraft,
            repair_prompt(
                request,
                "goal_profile",
                profile.model_dump(mode="json", by_alias=True),
                failed_checks,
                english_100_enabled=getattr(self, "_english_goals_100_enabled", False),
            ),
            goal_language(request),
            request=request,
        )
