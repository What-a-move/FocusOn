"""#497: a study-looking screen is RELATED only with goal evidence.

Reproduces the QA reports with a fixed classifier and a fixed JEV judge:
- 로그인 API 개발 + unrelated short video -> 0 seconds of goal activity
- 로그인 API 개발 + related tutorial -> attributed to the goal
- too little information -> stays UNCERTAIN (판단 보류)
"""
import copy
import json
import logging
import math
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from AI.src.main import create_app
from AI.src.models.screen_activity.activity import model_result
from AI.src.models.screen_activity.jev_goal_matcher import JevGoalMatchResult

KEY = "local-test-key-only-0123456789abcdef"
PATH = "/internal/v1/analysis-runs"
HEADERS = {"Authorization": f"Bearer {KEY}", "X-Trace-Id": "trace-497-repro"}
GOAL = "로그인 API 개발"
PROFILE = {"mainTopic": "로그인 API", "purpose": "IMPLEMENTATION",
           "coreTopics": ["JWT 인증", "세션 관리", "REST API 설계"]}
STUDY = (.98, .01, .01)  # the activity classifier is fooled by a lecture-like title

SHORT_TITLE = "다이어트 중인 고양이, 급식기 소리 듣자마자 ㅋㅋ #shorts"
SHORT_BODY = f"{SHORT_TITLE}\n댓글 5\n{SHORT_TITLE}"  # what the Extension reads on a Shorts page
GAME_TITLE = "답답해서 만든 도파민 탱커 둠피스트 강의"
GAME_BODY = (f"{GAME_TITLE}\n게임 오버워치 2 프로즈 동영상 세부정보 댓글 233개 "
             "주적 논쟁 찢어버린 토론 궁극기 쓸 것 같은 플레이리스트 자기 자신이 유일한 카운터인 영웅 1위 "
             "현금 30만원 주면 풀어준다는 경찰의 현실 기동전사 건담 배틀 오퍼레이션 게임플레이")
TUTORIAL_TITLE = "스프링 시큐리티 JWT 1 : 실습 목표 및 간단한 동작 원리"
TUTORIAL_BODY = (f"{TUTORIAL_TITLE}\n챕터 모두 보기 개요 로직 간단 모식도 설명 "
                 "로그인 요청이 들어오면 필터에서 아이디와 비밀번호를 검증하고 JWT를 발급합니다. "
                 "이후 요청은 Authorization 헤더의 토큰 서명과 만료 시간을 확인해 인가합니다.")
REFERENCE_TITLE = "HTTP 쿠키 사용하기"
REFERENCE_BODY = (f"{REFERENCE_TITLE}\nHTTP 쿠키는 서버가 브라우저로 전송하는 작은 데이터 조각입니다. "
                  "브라우저는 쿠키를 저장해 두었다가 같은 서버에 다시 요청할 때 함께 전송합니다. "
                  "Secure와 HttpOnly 속성으로 쿠키 접근을 제한할 수 있습니다.")


class FixedScores:
    """Activity classifier + E5 encoder stand-in; every goal term has the same cosine."""

    def __init__(self, scores=STUDY, similarity=.4):
        self.scores = scores
        self.similarity = similarity
        self.encoder = self

    def predict(self, payloads):
        return [model_result(self.scores) for _ in payloads]

    def embed(self, texts, *, role="passage"):
        if role == "query":
            s = self.similarity
            return {text: np.array([s, math.sqrt(1 - s * s), 0.]) for text in texts}
        return {text: np.array([1., 0., 0.]) for text in texts}


class FixedJev:
    def __init__(self, match=.01, *, different=.2, study=.02, error=None):
        self.match, self.different, self.study, self.error = match, different, study, error
        self.calls = []

    async def judge(self, *, title, body, content_source, goals):
        self.calls.append(content_source)
        if self.error is not None:
            raise self.error
        return JevGoalMatchResult(goal_scores={goal.goal_id: self.match for goal in goals},
                                  different_study_topic=self.different, study_material=self.study)

    async def aclose(self):
        return None


@pytest.fixture
def base():
    payload = json.loads((Path(__file__).parents[1] / "examples/analysis-reception.json").read_text())
    payload["request"]["goalSnapshot"] = payload["goal"]["text"] = GOAL
    payload["goal"]["goalProfile"] = PROFILE
    return payload


def screen(base, *, title, body=None, source="CHROME_DOM", screen_type=None, host="www.youtube.com"):
    payload = copy.deepcopy(base)
    request = payload["request"]
    request["contentSource"] = payload["context"]["contentSource"] = source
    request["metadata"].update(pageTitle=title, urlHost=host)
    if body is None:
        request.pop("contentPayload")
    else:
        request["contentPayload"] = {"text": body}
    if screen_type is not None:
        request["screenType"] = screen_type
    return payload


def analyze(payload, *, classifier=None, jev=None):
    classifier = classifier or FixedScores()
    with TestClient(create_app(api_key=KEY, classifier_factory=lambda: classifier,
                               jev_goal_matcher_factory=(lambda: jev) if jev else None)) as client:
        response = client.post(PATH, json=payload, headers=HEADERS)
    assert response.status_code == 200, response.text
    return response.json()


def goal_activity_seconds(results_with_seconds):
    """Backend rule (API_CONTRACT goalFocusTimes): only RELATED + MATCHED counts for a goal."""
    return sum(seconds for result, seconds in results_with_seconds
               if result["decision"] == "RELATED" and result["matchStatus"] == "MATCHED")


def test_unrelated_short_video_gives_zero_goal_activity(base):
    jev = FixedJev(match=.01, different=.17, study=.02)
    tab = analyze(screen(base, title=SHORT_TITLE, source="TAB_META"), jev=jev)
    dom = analyze(screen(base, title=SHORT_TITLE, body=SHORT_BODY, screen_type="SHORT_VIDEO"), jev=jev)

    # Title only is never enough to call it unrelated; the body with SHORT_VIDEO is.
    assert (tab["decision"], tab["matchStatus"]) == ("UNCERTAIN", None)
    assert (dom["decision"], dom["reasonCode"], dom["matchStatus"]) == (
        "UNRELATED", "SEMANTIC_GOAL_MISMATCH", None)
    assert goal_activity_seconds([(tab, 5), (dom, 55)]) == 0


def test_short_video_without_screen_type_is_never_goal_activity(base):
    # Today's Extension sends no screenType; the short body cannot be matched -> 판단 보류.
    jev = FixedJev(match=.01, study=.02)
    result = analyze(screen(base, title=SHORT_TITLE, body=SHORT_BODY), jev=jev)
    assert (result["decision"], result["reasonCode"], result["matchStatus"]) == (
        "UNCERTAIN", "INSUFFICIENT_CONTEXT", None)
    assert jev.calls == []
    assert goal_activity_seconds([(result, 60)]) == 0


def test_short_video_type_alone_does_not_make_it_unrelated(base):
    # A login short that JEV cannot attribute is still study material: hold, not off-task.
    related_short = "로그아웃해도 토큰은 왜 계속 통할까 — JWT | CS 기초 19 #Shorts"
    result = analyze(screen(base, title=related_short, body=f"{related_short}\n댓글\n{related_short}",
                            screen_type="SHORT_VIDEO"),
                     jev=FixedJev(match=.47, different=.02, study=.97))
    assert (result["decision"], result["matchStatus"]) == ("UNCERTAIN", None)


def test_related_short_video_can_be_goal_activity(base):
    related_short = "Spring Security Login Flow in 7 Seconds! (Super Fast Explanation)"
    result = analyze(screen(base, title=related_short, body=f"{related_short}\n댓글\n{related_short}",
                            screen_type="SHORT_VIDEO"),
                     classifier=FixedScores(similarity=.9), jev=FixedJev(match=.9, different=.02, study=.97))
    assert (result["decision"], result["matchedGoalId"], result["matchStatus"]) == (
        "RELATED", "goal-demo", "MATCHED")


def test_related_tutorial_is_goal_activity(base):
    jev = FixedJev(match=.82, different=.03, study=.99)
    result = analyze(screen(base, title=TUTORIAL_TITLE, body=TUTORIAL_BODY),
                     classifier=FixedScores(similarity=.9), jev=jev)
    assert (result["decision"], result["reasonCode"], result["matchedGoalId"], result["matchStatus"]) == (
        "RELATED", "SEMANTIC_GOAL_MATCH", "goal-demo", "MATCHED")
    assert goal_activity_seconds([(result, 120)]) == 120


def test_game_lecture_is_unrelated_even_when_classifier_calls_it_study(base):
    result = analyze(screen(base, title=GAME_TITLE, body=GAME_BODY), jev=FixedJev(match=.01, different=.6, study=.04))
    assert (result["decision"], result["reasonCode"], result["matchStatus"]) == (
        "UNRELATED", "SEMANTIC_GOAL_MISMATCH", None)


def test_game_guide_with_different_topic_is_not_far(base):
    # #558: JEV calls it a different topic (0.69) but not study material (0.04): no RELATED/FAR leak.
    result = analyze(screen(base, title=GAME_TITLE, body=GAME_BODY), jev=FixedJev(match=.01, different=.69, study=.04))
    assert (result["decision"], result["reasonCode"], result["matchStatus"]) == (
        "UNRELATED", "SEMANTIC_GOAL_MISMATCH", None)


@pytest.mark.parametrize("study", [.99, .36, float("nan")])
def test_unmatched_study_material_is_held_not_unrelated(base, study):
    # A nearby topic (cookies for a JWT login goal) or a missing answer is weak evidence only.
    result = analyze(screen(base, title=REFERENCE_TITLE, body=REFERENCE_BODY, host="developer.mozilla.org"),
                     jev=FixedJev(match=.3, different=.06, study=study))
    assert (result["decision"], result["reasonCode"], result["matchStatus"]) == (
        "UNCERTAIN", "INSUFFICIENT_CONTEXT", None)


def test_other_subject_study_stays_far(base):
    # GOAL_ADD_PROMPT depends on RELATED/FAR for clearly different study (DR-030).
    rust = "What is Ownership? - The Rust Programming Language"
    body = (f"{rust}\nOwnership is a set of rules that govern how a Rust program manages memory. "
            "Each value in Rust has an owner, there can only be one owner at a time, "
            "and when the owner goes out of scope, the value will be dropped.")
    result = analyze(screen(base, title=rust, body=body, host="doc.rust-lang.org"),
                     jev=FixedJev(match=.02, different=.9, study=.99))
    assert (result["decision"], result["matchedGoalId"], result["matchStatus"]) == ("RELATED", None, "FAR")


@pytest.mark.parametrize("case", ["title_only", "short_body", "jev_failed", "no_matcher"])
def test_insufficient_information_stays_uncertain(base, case):
    jev = FixedJev(match=.3, study=.9)
    if case == "title_only":
        payload = screen(base, title="로그인", source="TAB_META")
    elif case == "short_body":
        payload = screen(base, title="로그인", body="로그인\n아이디 비밀번호 로그인")
    else:
        payload = screen(base, title=TUTORIAL_TITLE, body=TUTORIAL_BODY)
        jev = FixedJev(error=TimeoutError()) if case == "jev_failed" else None
    result = analyze(payload, jev=jev)
    assert (result["decision"], result["matchStatus"], result["matchedGoalId"]) == ("UNCERTAIN", None, None)
    assert result["reasonCode"] == ("ANALYSIS_UNAVAILABLE" if case == "jev_failed" else "INSUFFICIENT_CONTEXT")


def test_metadata_never_becomes_unrelated_from_goal_evidence(base):
    result = analyze(screen(base, title=GAME_TITLE, source="TAB_META"), jev=FixedJev(match=.01, study=.01))
    assert (result["decision"], result["reasonCode"]) == ("UNCERTAIN", "INSUFFICIENT_CONTEXT")


def test_unknown_screen_type_is_rejected(base):
    result_payload = screen(base, title=SHORT_TITLE, body=SHORT_BODY, screen_type="SHORTS")
    with TestClient(create_app(api_key=KEY, classifier_factory=FixedScores)) as client:
        assert client.post(PATH, json=result_payload, headers=HEADERS).status_code == 422


def test_decision_log_traces_the_rule_without_text(base, caplog):
    caplog.set_level(logging.INFO)
    analyze(screen(base, title=GAME_TITLE, body=GAME_BODY, screen_type="SHORT_VIDEO"),
            jev=FixedJev(match=.01, different=.6, study=.04))
    events = [json.loads(record.getMessage()) for record in caplog.records
              if record.getMessage().startswith("{") and "screen-analysis" in record.getMessage()]
    assert [event["event"] for event in events] == ["ai.call.start", "ai.call.ok"]
    done = events[-1]
    assert done["traceId"] == "trace-497-repro"
    assert {key: done[key] for key in ("contentSource", "hasBody", "screenType", "modelTop1", "modelTop2",
                                       "rule", "decision", "reasonCode", "matchStatus", "jevState")} == {
        "contentSource": "CHROME_DOM", "hasBody": True, "screenType": "SHORT_VIDEO",
        "modelTop1": "STUDY", "modelTop2": "OFF_TASK", "rule": "goal_not_study_material",
        "decision": "UNRELATED", "reasonCode": "SEMANTIC_GOAL_MISMATCH", "matchStatus": None, "jevState": "OK",
    }
    assert done["modelTop1Score"] == pytest.approx(.98) and done["modelMarginPp"] == pytest.approx(97.0)
    assert done["jevStudyMaterial"] == pytest.approx(.04) and done["goalJevMax"] == pytest.approx(.01)
    assert done["titleLen"] == len(GAME_TITLE) and done["textLen"] == len(GAME_BODY)
    assert "confidence" not in done  # model scores are not the user-facing confidence
    text = caplog.text
    for secret in (GAME_TITLE, "오버워치", "www.youtube.com", GOAL, "로그인 API", "JWT 인증"):
        assert secret not in text
