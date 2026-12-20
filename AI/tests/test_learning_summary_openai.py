import json
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from src.learning_summary_demo import DemoEvidence
from src.learning_summary_openai import (
    GENERATION_BUDGET_SECONDS,
    SYNTHETIC_DOM_PAGES,
    SYNTHETIC_GOAL,
    _validated_summary,
    generate_fixed_synthetic_summary,
    generate_synthetic_dom_summary,
    LearningSummary,
    SummaryDraft,
)
from src.learning_summary_demo import SyntheticDOMPage, evidence_from_dom_pages

FIXTURE_EVIDENCE = evidence_from_dom_pages(SYNTHETIC_DOM_PAGES)


def claude_response(output, stop_reason="end_turn"):
    """Shape of an Anthropic messages.create response with JSON structured output."""
    text = "" if output is None else json.dumps(output, ensure_ascii=False)
    return SimpleNamespace(stop_reason=stop_reason, content=[SimpleNamespace(type="text", text=text)])


def valid_output():
    return {
        "keyConcepts": [
            {
                "name": "queryKey",
                "briefExplanation": "같은 queryKey와 기존 캐시 재사용",
                "sessionEvidence": "queryKey와 캐시 재사용 내용 확인",
                "evidenceIds": ["e1"],
                "evidenceQuotes": ["같은 queryKey는 기존 캐시를 재사용합니다"],
            },
            {
                "name": "staleTime",
                "briefExplanation": "staleTime과 신선한 데이터로 취급",
                "sessionEvidence": "staleTime 동안 신선한 데이터 확인",
                "evidenceIds": ["e2"],
                "evidenceQuotes": ["staleTime 동안 데이터는 신선한 것으로 취급됩니다"],
            },
        ],
    }


class LearningSummaryOpenAITests(unittest.TestCase):
    def test_fixed_fixture_only_and_provider_contract(self):
        client = Mock()
        client.messages.create.return_value = claude_response(valid_output())
        result = generate_fixed_synthetic_summary(client=client, model="test-model")
        self.assertEqual(result.status, "READY")
        kwargs = client.messages.create.call_args.kwargs
        self.assertEqual(client.messages.create.call_count, 1)
        self.assertEqual(kwargs["model"], "test-model")
        self.assertEqual(kwargs["timeout"].read, GENERATION_BUDGET_SECONDS)
        self.assertEqual(kwargs["timeout"].connect, 5.0)
        self.assertEqual(kwargs["output_config"]["format"]["type"], "json_schema")
        self.assertIs(kwargs["output_config"]["format"]["schema"]["additionalProperties"], False)
        sent = kwargs["messages"][0]["content"]
        self.assertIn(SYNTHETIC_GOAL, sent)
        self.assertNotIn(SYNTHETIC_DOM_PAGES[0].title, sent)
        self.assertIn("queryKey", sent)
        self.assertNotIn("https://", sent)
        self.assertEqual(set(result.summary), {"overview", "keyConcepts", "nextStartPrompt"})
        self.assertEqual(set(result.summary["keyConcepts"][0]), {"name", "briefExplanation", "sessionEvidence"})
        self.assertEqual(result.summary["overview"], "queryKey, staleTime 개념을 살펴봤어요.")
        self.assertEqual(result.summary["nextStartPrompt"], "다음에는 staleTime에서 살펴본 내용부터 이어가세요.")

    def test_no_key_does_not_call_provider(self):
        with patch.dict("os.environ", {}, clear=True):
            self.assertEqual(generate_fixed_synthetic_summary().status, "FAILED")

    def test_bad_model_output_is_rejected(self):
        cases = []
        no_evidence = valid_output()
        no_evidence["keyConcepts"] = []
        cases.append(no_evidence)
        invented = valid_output()
        invented["keyConcepts"][0]["evidenceIds"] = ["invented"]
        cases.append(invented)
        wrong_concept = valid_output()
        wrong_concept["keyConcepts"][0]["name"] = "invented"
        cases.append(wrong_concept)
        pii = valid_output()
        pii["keyConcepts"][0]["briefExplanation"] = "test@example.com 주소를 확인했습니다."
        cases.append(pii)
        achievement = valid_output()
        achievement["keyConcepts"][0]["briefExplanation"] = "queryKey를 완벽히 이해했습니다."
        cases.append(achievement)
        unsupported = valid_output()
        unsupported["keyConcepts"][0]["briefExplanation"] = "queryKey가 메모리 사용량을 30% 줄입니다."
        cases.append(unsupported)
        extra_field = valid_output()
        extra_field["url"] = "hidden"
        cases.append(extra_field)
        for output in cases:
            with self.subTest(output=output):
                client = Mock()
                client.messages.create.return_value = claude_response(output)
                result = generate_fixed_synthetic_summary(client=client)
                # Rejected concepts are dropped; other concepts that passed may still be shown.
                if result.status == "READY":
                    bad = output["keyConcepts"][0]
                    shown = result.summary["keyConcepts"]
                    self.assertNotIn(
                        {key: bad[key] for key in ("name", "briefExplanation", "sessionEvidence")}, shown)
                    self.assertEqual(len(shown), 1)
                else:
                    self.assertEqual(result.status, "FAILED")

        unsupported_overview = valid_output()
        unsupported_overview["overview"] = "메모리 사용량이 감소했습니다."
        client = Mock()
        client.messages.create.return_value = claude_response(unsupported_overview)
        result = generate_fixed_synthetic_summary(client=client)
        self.assertEqual(result.status, "READY")
        self.assertNotIn("메모리 사용량", result.summary["overview"])
        self.assertEqual(result.summary["overview"], "queryKey, staleTime 개념을 살펴봤어요.")

    def test_refusal_timeout_and_provider_failure_are_failed(self):
        for response in (claude_response(None, "refusal"), TimeoutError(), RuntimeError("secret")):
            client = Mock()
            if isinstance(response, Exception):
                client.messages.create.side_effect = response
            else:
                client.messages.create.return_value = response
            self.assertEqual(generate_fixed_synthetic_summary(client=client).status, "FAILED")

    def test_quiz_and_recommendation_fields_are_rejected_at_both_boundaries(self):
        from pydantic import ValidationError
        for field in ("reviewQuestions", "recommendedConcepts"):
            output = valid_output()
            output[field] = []
            self.assertIsNone(_validated_summary(output, FIXTURE_EVIDENCE))
        ungrounded_next = valid_output()
        ungrounded_next["nextStartPrompt"] = "새로운 개념을 공부하세요."
        fallback = _validated_summary(ungrounded_next, FIXTURE_EVIDENCE)
        self.assertIsNotNone(fallback)
        self.assertNotIn("새로운 개념", fallback["nextStartPrompt"])
        summary = _validated_summary(valid_output(), FIXTURE_EVIDENCE)
        for field in ("reviewQuestions", "recommendedConcepts"):
            with self.assertRaises(ValidationError):
                LearningSummary.model_validate(summary | {field: []})
        self.assertIs(SummaryDraft.model_json_schema()["additionalProperties"], False)
        self.assertIs(LearningSummary.model_json_schema()["additionalProperties"], False)

    def test_source_copies_questions_and_ungrounded_concepts_are_rejected(self):
        quote = valid_output()
        quote["keyConcepts"][0]["sessionEvidence"] = FIXTURE_EVIDENCE[0].observation
        question = valid_output()
        question["keyConcepts"][0]["briefExplanation"] = "queryKey는 무엇인가요?"
        ungrounded = valid_output()
        ungrounded["keyConcepts"][0]["name"] = "GraphQL"
        for output in (quote, question, ungrounded):
            self.assertIsNone(_validated_summary(output, FIXTURE_EVIDENCE))

    def test_grounded_overview_and_next_start_prompt_follow_model_or_fall_back_safely(self):
        from src.learning_summary_openai import generate_synthetic_evidence_summary

        math_evidence = [
            DemoEvidence("이차함수 그래프의 꼭짓점"),
            DemoEvidence("대칭축"),
        ]
        good_output = {
            "overview": "이차함수 그래프의 꼭짓점과 대칭축을 살펴봤어요.",
            "keyConcepts": [
                {
                    "name": "이차함수 그래프의 꼭짓점",
                    "briefExplanation": "포물선이 방향을 바꾸는 기준점이에요.",
                    "sessionEvidence": "이차함수 그래프의 꼭짓점 개념을 확인했어요.",
                    "evidenceIds": ["e1"],
                    "evidenceQuotes": ["이차함수 그래프의 꼭짓점"],
                },
                {
                    "name": "대칭축",
                    "briefExplanation": "그래프를 좌우 대칭으로 나누는 중심선이에요.",
                    "sessionEvidence": "대칭축의 성질을 살펴봤어요.",
                    "evidenceIds": ["e2"],
                    "evidenceQuotes": ["대칭축"],
                },
            ],
            "nextStartPrompt": "다음에는 그래프에서 대칭축을 찾는 문제부터 이어가세요.",
        }
        client = Mock()
        client.messages.create.return_value = claude_response(good_output)
        res = generate_synthetic_evidence_summary("이차함수 그래프 문제 5개 풀기", math_evidence, client=client)
        self.assertEqual(res.status, "READY")
        self.assertEqual(client.messages.create.call_count, 1)
        self.assertEqual(res.summary["overview"], "이차함수 그래프의 꼭짓점과 대칭축을 살펴봤어요.")
        self.assertEqual(res.summary["nextStartPrompt"], "다음에는 그래프에서 대칭축을 찾는 문제부터 이어가세요.")

        for bad_ov, bad_next in (
            ("이차함수 그래프의 꼭짓점을 살펴봤습니다.", "대칭축을 완벽히 이해했어요."),
            ("대칭축이 궁금한가요?", "다음에는 Redis 캐시를 먼저 살펴보세요."),
            ("관련 근거 2개를 확인했습니다.", "대칭축 문제 99개를 풀어보세요."),
        ):
            with self.subTest(bad_ov=bad_ov, bad_next=bad_next):
                bad_client = Mock()
                bad_client.messages.create.return_value = claude_response({
                    **good_output,
                    "overview": bad_ov,
                    "nextStartPrompt": bad_next,
                })
                fb = generate_synthetic_evidence_summary("이차함수 그래프 문제 5개 풀기", math_evidence, client=bad_client)
                self.assertEqual(fb.status, "READY")
                self.assertEqual(bad_client.messages.create.call_count, 1)
                self.assertEqual(fb.summary["overview"], "이차함수 그래프의 꼭짓점과 대칭축을 살펴봤어요.")
                self.assertEqual(fb.summary["nextStartPrompt"], "다음에는 대칭축 관련 문제부터 이어가세요.")

    def test_english_goal_summary_uses_english_and_rejects_korean_leak(self):
        from src.learning_summary_openai import generate_synthetic_evidence_summary

        en_evidence = [
            DemoEvidence("Quadratic vertex"),
            DemoEvidence("Axis of symmetry"),
        ]
        en_output = {
            "overview": "Reviewed the quadratic vertex and axis of symmetry.",
            "keyConcepts": [
                {
                    "name": "Quadratic vertex",
                    "briefExplanation": "Turning point of the parabola.",
                    "sessionEvidence": "Reviewed Quadratic vertex in this session.",
                    "evidenceIds": ["e1"],
                    "evidenceQuotes": ["Quadratic vertex"],
                },
                {
                    "name": "Axis of symmetry",
                    "briefExplanation": "Vertical line dividing the parabola evenly.",
                    "sessionEvidence": "Reviewed Axis of symmetry in this session.",
                    "evidenceIds": ["e2"],
                    "evidenceQuotes": ["Axis of symmetry"],
                },
            ],
            "nextStartPrompt": "Next, continue with practice problems finding the axis of symmetry.",
        }
        client = Mock()
        client.messages.create.return_value = claude_response(en_output)
        res = generate_synthetic_evidence_summary("Solve 5 quadratic graph problems", en_evidence, client=client)
        self.assertEqual(res.status, "READY")
        self.assertIn("Output language: English.", client.messages.create.call_args.kwargs["system"])
        self.assertEqual(res.summary["overview"], en_output["overview"])
        self.assertEqual(res.summary["nextStartPrompt"], en_output["nextStartPrompt"])

        leak_client = Mock()
        leak_client.messages.create.return_value = claude_response({
            **en_output,
            "overview": "한글이 섞인 Quadratic vertex 요약이에요.",
            "nextStartPrompt": "다음에는 Axis of symmetry 문제를 풀어보세요.",
        })
        fb = generate_synthetic_evidence_summary("Solve 5 quadratic graph problems", en_evidence, client=leak_client)
        self.assertEqual(fb.status, "READY")
        self.assertEqual(fb.summary["overview"], "Reviewed Quadratic vertex and Axis of symmetry in this session.")
        self.assertEqual(fb.summary["nextStartPrompt"], "Next, continue with practice problems on Axis of symmetry.")

    def test_withdrawn_consent_does_not_call_model(self):
        client = Mock()
        result = generate_synthetic_dom_summary(SYNTHETIC_GOAL, SYNTHETIC_DOM_PAGES, client=client, record_consent=False)
        self.assertEqual(result.status, "INSUFFICIENT_DATA")
        client.messages.create.assert_not_called()

    def test_more_than_five_concepts_and_oversized_output_are_rejected(self):
        too_many = valid_output()
        too_many["keyConcepts"] = [too_many["keyConcepts"][0]] * 6
        self.assertIsNone(_validated_summary(too_many, FIXTURE_EVIDENCE))
        too_long = valid_output()
        too_long["overview"] = "가" * 1201 + ". 핵심을 정리했습니다."
        self.assertIsNone(_validated_summary(too_long, FIXTURE_EVIDENCE))

    def test_unrelated_or_sensitive_evidence_cannot_be_used_as_grounding(self):
        result = _validated_summary(
            valid_output(),
            [DemoEvidence("다른 개념", "다른 자료", "RELATED")],
        )
        self.assertIsNone(result)

    def test_same_page_distinct_paragraphs_count_separately(self):
        page = SyntheticDOMPage(
            "DOCUMENTATION",
            "React Query 가이드",
            "useQuery는 queryKey를 기준으로 캐시합니다.\nstaleTime 동안 데이터는 신선한 것으로 취급됩니다.",
        )
        evidence = evidence_from_dom_pages([page])
        self.assertEqual(len(evidence), 2)
        self.assertEqual(evidence[0].concept, evidence[1].concept)

    def test_duplicate_paragraphs_and_non_related_pages_are_ignored(self):
        pages = [
            SyntheticDOMPage("DOCUMENTATION", "가이드", "캐시 데이터를 재사용합니다.\n캐시 데이터를 재사용합니다."),
            SyntheticDOMPage("DOCUMENTATION", "제외", "다른 내용을 설명하는 근거 문장입니다.", relation="EXCLUDED"),
        ]
        evidence = evidence_from_dom_pages(pages)
        self.assertEqual(len(evidence), 1)

    def test_openai_generation_skips_provider_when_less_than_two_paragraphs(self):
        client = Mock()
        page = SyntheticDOMPage("DOCUMENTATION", "가이드", "캐시 설명 한 문단입니다.")
        result = generate_synthetic_dom_summary("캐시 사용법을 공부한다", [page], client=client)
        self.assertEqual(result.status, "INSUFFICIENT_DATA")
        client.messages.create.assert_not_called()

    def test_otp_in_goal_or_page_never_reaches_provider(self):
        client = Mock()
        pages = [SyntheticDOMPage(
            "DOCUMENTATION", "가이드",
            "One-time code: 123456. 캐시 데이터를 재사용합니다.\nstaleTime 동안 신선한 데이터를 확인합니다.",
        )]
        result = generate_synthetic_dom_summary("React Query 공부", pages, client=client)
        self.assertEqual(result.status, "INSUFFICIENT_DATA")
        client.messages.create.assert_not_called()

        result = generate_synthetic_dom_summary("OTP: 123456 인증을 공부한다", SYNTHETIC_DOM_PAGES, client=client)
        self.assertEqual(result.status, "FAILED")
        client.messages.create.assert_not_called()


if __name__ == "__main__":
    unittest.main()


class SyntheticEvidenceContractTests(unittest.TestCase):
    def test_related_evidence_is_deduplicated_and_validated_before_generation(self):
        from src.learning_summary_openai import generate_synthetic_evidence_summary

        client = Mock()
        client.messages.create.return_value = claude_response(valid_output())
        evidence = list(FIXTURE_EVIDENCE) + [
            FIXTURE_EVIDENCE[0],
            DemoEvidence("secret", "contact person@example.com"),
            DemoEvidence("other", "unrelated observation", label="UNRELATED"),
        ]
        result = generate_synthetic_evidence_summary(SYNTHETIC_GOAL, evidence, client=client)
        self.assertEqual(result.status, "READY")
        self.assertEqual(result.accepted_count, 2)
        self.assertEqual(set(result.summary), {"overview", "keyConcepts", "nextStartPrompt"})
        sent = client.messages.create.call_args.kwargs["messages"][0]["content"]
        self.assertNotIn("person@example.com", sent)
        self.assertNotIn("unrelated observation", sent)

    def test_insufficient_or_denied_consent_never_calls_model(self):
        from src.learning_summary_openai import generate_synthetic_evidence_summary

        client = Mock()
        self.assertEqual(generate_synthetic_evidence_summary(
            SYNTHETIC_GOAL, [FIXTURE_EVIDENCE[0], FIXTURE_EVIDENCE[0]], client=client
        ).status, "INSUFFICIENT_DATA")
        self.assertEqual(generate_synthetic_evidence_summary(
            SYNTHETIC_GOAL, FIXTURE_EVIDENCE, client=client, record_consent=False
        ).status, "INSUFFICIENT_DATA")
        client.messages.create.assert_not_called()

    def test_provider_failure_and_invalid_output_fail_closed(self):
        from src.learning_summary_openai import generate_synthetic_evidence_summary

        client = Mock()
        client.messages.create.side_effect = TimeoutError()
        self.assertEqual(generate_synthetic_evidence_summary(
            SYNTHETIC_GOAL, FIXTURE_EVIDENCE, client=client
        ).status, "FAILED")
        client.messages.create.side_effect = None
        client.messages.create.return_value = claude_response({"keyConcepts": []})
        self.assertEqual(generate_synthetic_evidence_summary(
            SYNTHETIC_GOAL, FIXTURE_EVIDENCE, client=client
        ).status, "FAILED")


    def test_page_type_sensitive_data_is_dropped_and_text_is_trimmed(self):
        from src.learning_summary_openai import generate_synthetic_evidence_summary

        client = Mock()
        client.messages.create.return_value = claude_response(valid_output())
        padded = DemoEvidence(FIXTURE_EVIDENCE[0].concept,
                              " " * 130 + FIXTURE_EVIDENCE[0].observation + " ")
        sensitive_page = DemoEvidence("safe", "a safe observation", page_type="person@example.com")
        result = generate_synthetic_evidence_summary(
            SYNTHETIC_GOAL, [padded, FIXTURE_EVIDENCE[1], sensitive_page], client=client)
        self.assertEqual(result.status, "READY")
        self.assertEqual(result.accepted_count, 2)
        sent = client.messages.create.call_args.kwargs["messages"][0]["content"]
        self.assertNotIn("person@example.com", sent)
        self.assertNotIn(" " * 130, sent)


class ConceptOnlyEvidenceTests(unittest.TestCase):
    """Backend sends concept labels (#416, #439), so names must come from those labels."""

    EVIDENCE = [DemoEvidence("React useEffect"), DemoEvidence("React useState")]

    def _concept(self, name, ref="e1", quote="React useEffect"):
        return {"name": name, "briefExplanation": "렌더링 뒤에 실행할 작업을 정하는 방식",
                "sessionEvidence": "세션에서 다룬 개념", "evidenceIds": [ref], "evidenceQuotes": [quote]}

    def test_unrelated_concept_name_is_not_accepted_with_a_valid_quote(self):
        from src.learning_summary_openai import generate_synthetic_evidence_summary

        client = Mock()
        client.messages.create.return_value = claude_response({"keyConcepts": [self._concept("트랜잭션")]})
        result = generate_synthetic_evidence_summary("React 훅 공부하기", self.EVIDENCE, client=client)
        self.assertEqual(result.status, "FAILED")
        self.assertIn("UNGROUNDED_NAME", result.failure_codes)

    def test_valid_concepts_return_without_a_second_model_call(self):
        from src.learning_summary_openai import generate_synthetic_evidence_summary

        client = Mock()
        client.messages.create.return_value = claude_response({"keyConcepts": [
            self._concept("useEffect 훅"), self._concept("트랜잭션", "e2", "React useState")]})
        result = generate_synthetic_evidence_summary("React 훅 공부하기", self.EVIDENCE, client=client)
        self.assertEqual(result.status, "READY")
        self.assertEqual([item["name"] for item in result.summary["keyConcepts"]], ["useEffect 훅"])
        self.assertEqual(client.messages.create.call_count, 1)

    def test_trace_id_from_caller_is_used_for_provider_logs(self):
        from src.learning_summary_openai import generate_synthetic_evidence_summary

        client = Mock()
        client.messages.create.return_value = claude_response({"keyConcepts": [self._concept("useEffect 훅")]})
        trace = "11111111-2222-4333-8444-555555555555"
        with self.assertLogs("src.learning_summary_openai", level="INFO") as logs:
            generate_synthetic_evidence_summary("React 훅 공부하기", self.EVIDENCE, client=client, trace_id=trace)
        self.assertTrue(any(trace in line for line in logs.output))


class IdentifierConceptTests(unittest.TestCase):
    """#462: identifier labels such as JwtDecoder are explained with common acronyms."""

    EVIDENCE = [DemoEvidence("JwtDecoder"), DemoEvidence("SecurityFilterChain")]

    def _concept(self, name, explanation, ref):
        return {"name": name, "briefExplanation": explanation, "sessionEvidence": "세션에서 다룬 개념",
                "evidenceIds": [ref], "evidenceQuotes": [name]}

    def test_common_acronyms_do_not_reject_the_explanation(self):
        from src.learning_summary_openai import generate_synthetic_evidence_summary

        client = Mock()
        client.messages.create.return_value = claude_response({"keyConcepts": [
            self._concept("JwtDecoder", "JWT 토큰을 파싱하고 서명을 검증하는 구성 요소", "e1"),
            self._concept("SecurityFilterChain", "HTTP 요청에 적용할 보안 필터의 순서를 정하는 설정", "e2"),
        ]})
        result = generate_synthetic_evidence_summary("Spring Security JWT 필터 구현", self.EVIDENCE, client=client)
        self.assertEqual(result.status, "READY")
        self.assertEqual(len(result.summary["keyConcepts"]), 2)

    def test_invented_code_identifier_is_still_rejected(self):
        from src.learning_summary_openai import generate_synthetic_evidence_summary

        for identifier in ("SecurityContextHolder", "JWT123"):
            with self.subTest(identifier=identifier):
                client = Mock()
                client.messages.create.return_value = claude_response({"keyConcepts": [
                    self._concept("JwtDecoder", f"검증 뒤 결과를 {identifier}에 넣는 구성 요소", "e1"),
                ]})
                result = generate_synthetic_evidence_summary(
                    "Spring Security JWT 필터 구현", self.EVIDENCE, client=client
                )
                self.assertEqual(result.status, "FAILED")
                self.assertIn("UNSUPPORTED_DETAIL", result.failure_codes)


class BilingualConceptGroundingTests(unittest.TestCase):
    """Korean concept names grounded via English DOM evidence must be accepted without loosening hallucinations."""

    ENGLISH_DOM_EVIDENCE = [
        DemoEvidence(
            "의존성 배열",
            "Pass a dependency array to useEffect so React only re-runs the effect when reactive values change.",
        ),
        DemoEvidence(
            "클린업 함수",
            "Return a cleanup function from useEffect to cancel timers or subscriptions before the component unmounts.",
        ),
    ]

    def _concept(self, name, ref, quote, explanation="효과 실행 조건을 정하는 개념", session="세션 문서에서 확인한 내용"):
        return {
            "name": name,
            "briefExplanation": explanation,
            "sessionEvidence": session,
            "evidenceIds": [ref],
            "evidenceQuotes": [quote],
        }

    def test_korean_concept_names_citing_english_evidence_pass(self):
        from src.learning_summary_openai import generate_synthetic_evidence_summary

        client = Mock()
        client.messages.create.return_value = claude_response({
            "overview": "리액트 useEffect의 의존성 배열과 클린업 함수 동작 방식을 살펴봤어요.",
            "keyConcepts": [
                self._concept("의존성 배열", "e1", "Pass a dependency array to useEffect"),
                self._concept(
                    "클린업 함수 반환",
                    "e2",
                    "Return a cleanup function from useEffect",
                    explanation="구독이나 타이머 정리를 처리하는 함수",
                ),
            ],
            "nextStartPrompt": "다음에는 클린업 함수 동작을 실제 예제로 확인하는 문제부터 이어가세요.",
        })
        result = generate_synthetic_evidence_summary(
            "리액트 useEffect 의존성 배열 정리하기", self.ENGLISH_DOM_EVIDENCE, client=client
        )
        self.assertEqual(result.status, "READY")
        self.assertEqual([item["name"] for item in result.summary["keyConcepts"]], ["의존성 배열", "클린업 함수 반환"])

    def test_unrelated_or_half_hallucinated_korean_names_still_rejected(self):
        from src.learning_summary_openai import generate_synthetic_evidence_summary

        for bad_name in ("트랜잭션", "트랜잭션 배열", "정리 방식"):
            with self.subTest(bad_name=bad_name):
                client = Mock()
                client.messages.create.return_value = claude_response({
                    "keyConcepts": [
                        self._concept(bad_name, "e1", "Pass a dependency array to useEffect"),
                    ]
                })
                result = generate_synthetic_evidence_summary(
                    "리액트 useEffect 의존성 배열 정리하기", self.ENGLISH_DOM_EVIDENCE, client=client
                )
                self.assertEqual(result.status, "FAILED")
                self.assertIn("UNGROUNDED_NAME", result.failure_codes)


class SentenceGroundingAndLimitHardeningTests(unittest.TestCase):
    """Ensure ungrounded foreign topics, plain endings, substring keyword bugs, Hangul leaks, and UTF-16 overflow are blocked."""

    def test_mixed_ungrounded_topics_and_plain_korean_endings_fall_back(self):
        from src.learning_summary_openai import generate_synthetic_evidence_summary

        rq_evidence = [DemoEvidence("queryKey"), DemoEvidence("staleTime")]
        bad_cases = [
            ("queryKey와 Redis 트랜잭션을 살펴봤어요.", "다음에는 queryKey와 JWT 인증 구현부터 이어가세요."),
            ("queryKey를 살펴봤다.", "다음에는 staleTime 개념을 이어서 보자."),
            ("queryKey와 캐시 무효화를 살펴봤어요.", "다음에는 queryKey로 인증을 구현하세요."),
        ]
        for bad_ov, bad_next in bad_cases:
            with self.subTest(bad_ov=bad_ov, bad_next=bad_next):
                client = Mock()
                client.messages.create.return_value = claude_response({
                    "overview": bad_ov,
                    "keyConcepts": [
                        {
                            "name": "queryKey",
                            "briefExplanation": "캐시 항목을 구분하는 키",
                            "sessionEvidence": "queryKey 개념을 확인했어요.",
                            "evidenceIds": ["e1"],
                            "evidenceQuotes": ["queryKey"],
                        }
                    ],
                    "nextStartPrompt": bad_next,
                })
                res = generate_synthetic_evidence_summary("React Query 공부", rq_evidence, client=client)
                self.assertEqual(res.status, "READY")
                self.assertEqual(client.messages.create.call_count, 1)
                self.assertEqual(res.summary["overview"], "queryKey 개념을 살펴봤어요.")
                self.assertEqual(res.summary["nextStartPrompt"], "다음에는 queryKey에서 살펴본 내용부터 이어가세요.")

    def test_english_goal_blocks_korean_concept_names_and_ungrounded_english_topics(self):
        from src.learning_summary_demo import build_fallback_overview, next_start_prompt
        from src.learning_summary_openai import generate_synthetic_evidence_summary

        # "prefix" contains substring "fix" — must NOT trigger "implementing and testing".
        self.assertEqual(
            next_start_prompt("Reverse Polish notation", goal="Learn prefix notation", language="English"),
            "Next, continue from what you reviewed on Reverse Polish notation.",
        )
        self.assertEqual(
            build_fallback_overview(["의존성 배열", "Vertex form"], goal="Solve quadratic", language="English"),
            "Reviewed Vertex form in this session.",
        )

        en_evidence = [DemoEvidence("Vertex form"), DemoEvidence("Axis of symmetry")]
        # Hangul in English concept name must fail INVALID_CONCEPT
        bad_ko_client = Mock()
        bad_ko_client.messages.create.return_value = claude_response({
            "overview": "Reviewed Vertex form and Axis of symmetry.",
            "keyConcepts": [
                {
                    "name": "의존성 배열",
                    "briefExplanation": "Parabola form",
                    "sessionEvidence": "Reviewed in session",
                    "evidenceIds": ["e1"],
                    "evidenceQuotes": ["Vertex form"],
                }
            ],
            "nextStartPrompt": "Next, continue with practice problems on Vertex form.",
        })
        res_ko = generate_synthetic_evidence_summary("Solve 5 quadratic graph problems", en_evidence, client=bad_ko_client)
        self.assertEqual(res_ko.status, "FAILED")
        self.assertIn("INVALID_CONCEPT", res_ko.failure_codes)

        # English sentence mixing an ungrounded topic ("Redis" or "cache") falls back
        mixed_en = Mock()
        mixed_en.messages.create.return_value = claude_response({
            "overview": "Reviewed Vertex form and Redis in this session.",
            "keyConcepts": [
                {
                    "name": "Vertex form",
                    "briefExplanation": "Parabola form",
                    "sessionEvidence": "Reviewed in session",
                    "evidenceIds": ["e1"],
                    "evidenceQuotes": ["Vertex form"],
                }
            ],
            "nextStartPrompt": "Next, continue with cache invalidation on Vertex form.",
        })
        res_en = generate_synthetic_evidence_summary("Solve 5 quadratic graph problems", en_evidence, client=mixed_en)
        self.assertEqual(res_en.status, "READY")
        self.assertEqual(res_en.summary["overview"], "Reviewed Vertex form in this session.")
        self.assertEqual(res_en.summary["nextStartPrompt"], "Next, continue with practice problems on Vertex form.")

    def test_utf16_non_bmp_characters_are_counted_for_backend_limit(self):
        from src.learning_summary_openai import _within_summary_limits

        # 500 emoji = 500 Python chars, but 1000 UTF-16 code units; plus 300 ASCII chars = 1300 UTF-16 (> 1200)
        summary = {
            "overview": "😀" * 500,
            "keyConcepts": [
                {
                    "name": "ConceptA",
                    "briefExplanation": "a" * 150,
                    "sessionEvidence": "b" * 142,
                }
            ],
            "nextStartPrompt": "Next.",
        }
        self.assertFalse(_within_summary_limits(summary))

    def test_source_copy_repair_payload_includes_field_and_copied_text(self):
        first = valid_output()
        first["keyConcepts"][0]["sessionEvidence"] = FIXTURE_EVIDENCE[0].observation
        first["keyConcepts"][1]["briefExplanation"] = FIXTURE_EVIDENCE[1].observation
        repaired = valid_output()
        repaired["repairExplanation"] = "원문 복사 구절을 요약 표현으로 바꿨습니다."
        client = Mock()
        client.messages.create.side_effect = [claude_response(first), claude_response(repaired)]

        result = generate_synthetic_dom_summary(SYNTHETIC_GOAL, SYNTHETIC_DOM_PAGES, client=client)

        self.assertEqual(result.status, "READY")
        self.assertTrue(result.repair_attempted)
        self.assertEqual(client.messages.create.call_count, 2)
        sent_repair = json.loads(client.messages.create.call_args_list[1].kwargs["messages"][0]["content"])
        issues = {item["conceptIndex"]: item for item in sent_repair["validationIssues"]}
        self.assertEqual(issues[1]["code"], "SOURCE_COPY")
        self.assertEqual(issues[1]["field"], "sessionEvidence")
        self.assertIn(issues[1]["copiedText"], FIXTURE_EVIDENCE[0].observation.casefold())
        self.assertEqual(issues[2]["code"], "SOURCE_COPY")
        self.assertEqual(issues[2]["field"], "briefExplanation")
        self.assertIn(issues[2]["copiedText"], FIXTURE_EVIDENCE[1].observation.casefold())

    def test_source_copy_allows_concept_name_but_blocks_body_fields(self):
        from src.learning_summary_openai import generate_synthetic_evidence_summary

        short_obs = "React Query cache key"
        evidence = [
            DemoEvidence(short_obs, short_obs),
            DemoEvidence("staleTime option", "staleTime option keeps cached items fresh"),
        ]
        ok_draft = {
            "keyConcepts": [
                {
                    "name": short_obs,
                    "briefExplanation": "캐시 키 기준으로 조회 결과 재사용",
                    "sessionEvidence": "캐시 키 개념과 동작 방식 확인",
                    "evidenceIds": ["e1"],
                    "evidenceQuotes": [short_obs],
                },
                {
                    "name": "staleTime option",
                    "briefExplanation": "신선도 유지 구간 설정",
                    "sessionEvidence": "캐시 신선도 기준 확인",
                    "evidenceIds": ["e2"],
                    "evidenceQuotes": ["staleTime option"],
                },
            ],
        }
        client = Mock()
        client.messages.create.return_value = claude_response(ok_draft)
        result = generate_synthetic_evidence_summary(SYNTHETIC_GOAL, evidence, client=client)
        self.assertEqual(result.status, "READY")
        self.assertEqual(client.messages.create.call_count, 1)

        bad_draft = json.loads(json.dumps(ok_draft))
        bad_draft["keyConcepts"][0]["briefExplanation"] = short_obs
        bad_client = Mock()
        bad_client.messages.create.side_effect = [
            claude_response(bad_draft),
            claude_response({**ok_draft, "repairExplanation": "설명 문구를 새로 작성했습니다."}),
        ]
        bad_result = generate_synthetic_evidence_summary(SYNTHETIC_GOAL, evidence, client=bad_client)
        self.assertEqual(bad_result.status, "READY")
        self.assertIn("SOURCE_COPY", bad_result.failure_codes)

        # Long verbatim sentences (30+ chars) pasted into item.name must still be blocked.
        long_obs_1 = "Spring transaction propagation controls commit boundaries."
        long_obs_2 = "Setting readOnly skips dirty checking overhead in Hibernate."
        long_evidence = [
            DemoEvidence("transaction propagation", long_obs_1),
            DemoEvidence("readOnly flag", long_obs_2),
        ]
        long_name_draft = {
            "keyConcepts": [
                {
                    "name": long_obs_1,
                    "briefExplanation": "트랜잭션 전파가 커밋 범위를 결정",
                    "sessionEvidence": "트랜잭션 전파 동작 정리 확인",
                    "evidenceIds": ["e1"],
                    "evidenceQuotes": [long_obs_1],
                },
                {
                    "name": long_obs_2,
                    "briefExplanation": "읽기 전용 설정으로 변경 감지 생략",
                    "sessionEvidence": "readOnly 옵션 효과 확인",
                    "evidenceIds": ["e2"],
                    "evidenceQuotes": [long_obs_2],
                },
            ],
        }
        long_fixed = json.loads(json.dumps(long_name_draft))
        long_fixed["keyConcepts"][0]["name"] = "transaction propagation"
        long_fixed["keyConcepts"][1]["name"] = "readOnly flag"
        long_fixed["repairExplanation"] = "긴 문장 대신 핵심 개념명으로 줄였습니다."
        long_client = Mock()
        long_client.messages.create.side_effect = [
            claude_response(long_name_draft),
            claude_response(long_fixed),
        ]
        long_result = generate_synthetic_evidence_summary(SYNTHETIC_GOAL, long_evidence, client=long_client)
        self.assertEqual(long_result.status, "READY")
        self.assertEqual(long_client.messages.create.call_count, 2)
        sent_long = json.loads(long_client.messages.create.call_args_list[1].kwargs["messages"][0]["content"])
        self.assertEqual(sent_long["validationIssues"][0]["code"], "SOURCE_COPY")
        self.assertEqual(sent_long["validationIssues"][0]["field"], "name")

        # Short (12-23 char) phrases are allowed inside natural paraphrased prose,
        # but still blocked when pasted verbatim as the entire field value.
        short_cmd = "git rebase onto"
        short_cmd_ev = [
            DemoEvidence(short_cmd, short_cmd),
            DemoEvidence("interactive squash", "interactive squash"),
        ]
        natural_prose_draft = {
            "keyConcepts": [
                {
                    "name": short_cmd,
                    "briefExplanation": "다른 기준 커밋 위로 브랜치를 옮기는 명령어예요.",
                    "sessionEvidence": "git rebase onto 관련 내용을 살펴봤어요.",
                    "evidenceIds": ["e1"],
                    "evidenceQuotes": [short_cmd],
                },
                {
                    "name": "interactive squash",
                    "briefExplanation": "여러 커밋을 하나로 합치는 방식이에요.",
                    "sessionEvidence": "interactive squash 활용 흐름을 확인했어요.",
                    "evidenceIds": ["e2"],
                    "evidenceQuotes": ["interactive squash"],
                },
            ],
        }
        natural_client = Mock()
        natural_client.messages.create.return_value = claude_response(natural_prose_draft)
        natural_result = generate_synthetic_evidence_summary(SYNTHETIC_GOAL, short_cmd_ev, client=natural_client)
        self.assertEqual(natural_result.status, "READY")
        self.assertEqual(natural_client.messages.create.call_count, 1)

        exact_paste_draft = json.loads(json.dumps(natural_prose_draft))
        exact_paste_draft["keyConcepts"][0]["sessionEvidence"] = short_cmd
        exact_paste_draft["keyConcepts"][1]["briefExplanation"] = "interactive squash"
        paste_client = Mock()
        paste_client.messages.create.side_effect = [
            claude_response(exact_paste_draft),
            claude_response({**natural_prose_draft, "repairExplanation": "짧은 구절을 자연어 요약으로 바꿨습니다."}),
        ]
        paste_result = generate_synthetic_evidence_summary(SYNTHETIC_GOAL, short_cmd_ev, client=paste_client)
        self.assertEqual(paste_result.status, "READY")
        self.assertEqual(paste_client.messages.create.call_count, 2)
        self.assertIn("SOURCE_COPY", paste_result.failure_codes)

        # 24+ char sentences embedded inside natural prose remain blocked.
        long_sentence = "ordering rarely changed instructions earlier improves docker layer caching"
        embedded_ev = [
            DemoEvidence("layer caching", long_sentence),
            DemoEvidence("multi-stage builds", "multi-stage builds keep only runtime artifacts in final images"),
        ]
        embedded_bad = {
            "keyConcepts": [
                {
                    "name": "layer caching",
                    "briefExplanation": f"Notes state {long_sentence}.",
                    "sessionEvidence": "Reviewed layer caching order.",
                    "evidenceIds": ["e1"],
                    "evidenceQuotes": [long_sentence],
                },
                {
                    "name": "multi-stage builds",
                    "briefExplanation": "Notes state multi-stage builds keep only runtime artifacts in final images.",
                    "sessionEvidence": "Reviewed final image size.",
                    "evidenceIds": ["e2"],
                    "evidenceQuotes": ["multi-stage builds keep only runtime artifacts in final images"],
                },
            ],
        }
        embedded_ok = {
            "keyConcepts": [
                {
                    "name": "layer caching",
                    "briefExplanation": "Stable Dockerfile steps placed at the top reuse cached build layers.",
                    "sessionEvidence": "Reviewed layer caching order.",
                    "evidenceIds": ["e1"],
                    "evidenceQuotes": [long_sentence],
                },
                {
                    "name": "multi-stage builds",
                    "briefExplanation": "Separate build and runtime stages trim unneeded files from the output image.",
                    "sessionEvidence": "Reviewed final image size.",
                    "evidenceIds": ["e2"],
                    "evidenceQuotes": ["multi-stage builds keep only runtime artifacts in final images"],
                },
            ],
            "repairExplanation": "원문 문장을 새 표현으로 바꿔 작성했습니다.",
        }
        embedded_client = Mock()
        embedded_client.messages.create.side_effect = [
            claude_response(embedded_bad),
            claude_response(embedded_ok),
        ]
        embedded_result = generate_synthetic_evidence_summary(
            "Learn Docker build optimization", embedded_ev, client=embedded_client
        )
        self.assertEqual(embedded_result.status, "READY")
        self.assertEqual(embedded_client.messages.create.call_count, 2)
        self.assertIn("SOURCE_COPY", embedded_result.failure_codes)

    def test_invalid_repair_explanation_does_not_discard_valid_concepts(self):
        first = valid_output()
        first["keyConcepts"][0]["sessionEvidence"] = FIXTURE_EVIDENCE[0].observation
        first["keyConcepts"][1]["sessionEvidence"] = FIXTURE_EVIDENCE[1].observation
        repaired = valid_output()
        repaired["repairExplanation"] = FIXTURE_EVIDENCE[0].observation
        client = Mock()
        client.messages.create.side_effect = [claude_response(first), claude_response(repaired)]

        result = generate_synthetic_dom_summary(SYNTHETIC_GOAL, SYNTHETIC_DOM_PAGES, client=client)

        self.assertEqual(result.status, "READY")
        self.assertTrue(result.repair_attempted)
        self.assertIsNone(result.repair_explanation)
