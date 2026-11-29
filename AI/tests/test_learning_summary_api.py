"""Tests for POST /internal/v1/learning-summaries endpoint."""
from __future__ import annotations

import json
from types import SimpleNamespace

from fastapi.testclient import TestClient

from AI.src.main import create_app

KEY = "local-test-key-only-0123456789abcdef"
PATH = "/internal/v1/learning-summaries"
HEADERS = {"Authorization": f"Bearer {KEY}"}


def _fake_claude_client(payload: dict):
    class FakeMessages:
        def create(self, **kwargs):
            return SimpleNamespace(
                stop_reason="end_turn",
                content=[SimpleNamespace(type="text", text=json.dumps(payload, ensure_ascii=False))],
            )

    return SimpleNamespace(messages=FakeMessages())


def _sample_request(*, consent: bool = True, evidence_count: int = 2) -> dict:
    evidences = [
        {
            "concept": "useMutation",
            "observation": "useMutation은 서버 데이터를 변경하는 비동기 요청을 실행하고 onSuccess 콜백을 제공합니다.",
            "label": "RELATED",
            "pageType": "DOCUMENTATION",
        },
        {
            "concept": "invalidateQueries",
            "observation": "invalidateQueries를 호출하면 지정한 queryKey 캐시를 stale 상태로 표시해 재조회합니다.",
            "label": "RELATED",
            "pageType": "DOCUMENTATION",
        },
    ]
    return {
        "sessionId": "session-123",
        "goalSnapshot": "React Query 캐시 무효화 구현",
        "recordConsent": consent,
        "reviewEvidence": evidences[:evidence_count],
    }


def test_learning_summary_requires_backend_auth():
    app = create_app(api_key=KEY, classifier_factory=lambda: None)
    with TestClient(app) as client:
        res = client.post(PATH, json=_sample_request())
    assert res.status_code == 401


def test_learning_summary_returns_ready_with_two_grounded_evidences():
    draft = {
        "keyConcepts": [
            {
                "name": "React Query useMutation",
                "briefExplanation": "서버 데이터를 변경하는 비동기 요청을 실행하고 완료 콜백을 연결합니다.",
                "sessionEvidence": "onSuccess 콜백 흐름을 확인했습니다.",
                "evidenceIds": ["e1"],
                "evidenceQuotes": ["서버 데이터를 변경하는 비동기 요청을 실행하고 onSuccess 콜백을 제공합니다."],
            },
            {
                "name": "queryKey 캐시 무효화",
                "briefExplanation": "지정한 키의 캐시를 오래된 상태로 전환해 최신 데이터를 다시 가져옵니다.",
                "sessionEvidence": "invalidateQueries 호출 효과를 살펴봤습니다.",
                "evidenceIds": ["e2"],
                "evidenceQuotes": ["지정한 queryKey 캐시를 stale 상태로 표시해 재조회합니다."],
            },
        ]
    }
    app = create_app(api_key=KEY, classifier_factory=lambda: None)
    with TestClient(app) as client:
        app.state.learning_summary_client_factory = lambda: _fake_claude_client(draft)
        res = client.post(PATH, json=_sample_request(), headers=HEADERS)

    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "READY"
    assert body["acceptedCount"] == 2
    assert body["failureCodes"] == []
    summary = body["summary"]
    assert 1 <= len(summary["keyConcepts"]) <= 5
    assert summary["overview"]
    assert summary["nextStartPrompt"]


def test_learning_summary_returns_insufficient_data_without_consent_or_enough_evidence():
    app = create_app(api_key=KEY, classifier_factory=lambda: None)
    with TestClient(app) as client:
        no_consent = client.post(PATH, json=_sample_request(consent=False), headers=HEADERS)
        one_item = client.post(PATH, json=_sample_request(evidence_count=1), headers=HEADERS)
    assert no_consent.status_code == 200
    assert no_consent.json()["status"] == "INSUFFICIENT_DATA"
    assert no_consent.json()["summary"] is None
    assert one_item.status_code == 200
    assert one_item.json()["status"] == "INSUFFICIENT_DATA"


def test_learning_summary_rejects_sensitive_goal_with_422():
    req = _sample_request()
    req["goalSnapshot"] = "dev@example.com 계정 테스트"
    app = create_app(api_key=KEY, classifier_factory=lambda: None)
    with TestClient(app) as client:
        res = client.post(PATH, json=req, headers=HEADERS)
    assert res.status_code == 422


def test_learning_summary_returns_503_on_provider_error():
    class BrokenMessages:
        def create(self, **kwargs):
            raise TimeoutError("provider timeout")

    app = create_app(api_key=KEY, classifier_factory=lambda: None)
    with TestClient(app) as client:
        app.state.learning_summary_client_factory = lambda: SimpleNamespace(messages=BrokenMessages())
        res = client.post(PATH, json=_sample_request(), headers=HEADERS)
    assert res.status_code == 503


def test_learning_summary_accepts_concept_only_without_observation():
    draft = {
        "keyConcepts": [
            {
                "name": "useMutation",
                "briefExplanation": "데이터 변경 요청을 처리하는 훅입니다.",
                "sessionEvidence": "세션에서 useMutation 개념을 확인했습니다.",
                "evidenceIds": ["e1"],
                "evidenceQuotes": ["useMutation"],
            },
            {
                "name": "invalidateQueries",
                "briefExplanation": "지정한 키의 캐시를 갱신 대상으로 표시합니다.",
                "sessionEvidence": "세션에서 invalidateQueries 개념을 확인했습니다.",
                "evidenceIds": ["e2"],
                "evidenceQuotes": ["invalidateQueries"],
            },
        ]
    }
    req = {
        "sessionId": "session-123",
        "goalSnapshot": "React Query 캐시 무효화 구현",
        "recordConsent": True,
        "reviewEvidence": [
            {"concept": "useMutation", "label": "RELATED", "pageType": "DOCUMENTATION"},
            {"concept": "invalidateQueries", "observation": None, "label": "RELATED", "pageType": "DOCUMENTATION"},
        ],
    }
    app = create_app(api_key=KEY, classifier_factory=lambda: None)
    with TestClient(app) as client:
        app.state.learning_summary_client_factory = lambda: _fake_claude_client(draft)
        res = client.post(PATH, json=req, headers=HEADERS)

    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "READY"
    assert body["acceptedCount"] == 2
    assert len(body["summary"]["keyConcepts"]) == 2
