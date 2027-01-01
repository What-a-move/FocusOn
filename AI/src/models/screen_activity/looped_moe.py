"""Zero-Base 2-Expert Looped MoE + Bidirectional Multi-View Anchor Guard (S7z).

Combines the frozen IT-specialized TwoBranchHead (v13) with a domain-invariant
Multi-View Looped Transformer expert and bidirectional zero-shot activity anchor
guard. On in-distribution IT screens (non_it == 0), the gate stays at 0 so v13
predictions remain untouched; on out-of-distribution academic disciplines
(e.g., bioengineering, mechanical engineering, medicine, economics, humanities),
the gate smoothly blends in the topic-free Looped expert and anchor prior using
already-computed E5 embeddings (0 extra encoder passes, ~0.4 ms CPU overhead).
"""

from __future__ import annotations

import os
from typing import Any

import numpy as np
import torch
from torch import nn

LABELS = ("STUDY", "OFF_TASK", "UNCERTAIN")
BODY_SOURCES = frozenset({"CHROME_DOM", "DESKTOP_APP_OCR"})

# Domain-agnostic 3-class activity anchor queries used to precompute anchorEmbeddings.
ACTIVITY_ANCHORS: dict[str, tuple[str, ...]] = {
    "STUDY": (
        "대학 전공 과목의 이론, 개념, 원리, 공식, 메커니즘을 체계적으로 설명하는 교과서 및 학습 자료",
        "수업 강의 노트, 학술 논문, 개념 정리, 연습 문제 풀이 및 해설 문서",
        "수학, 물리, 화학, 생명공학, 기계공학, 의학, 경제학, 법학, 역사, 철학, 어학 문법을 공부하는 교육 자료",
        "소프트웨어 개발 공식 문서, 프로그래밍 튜토리얼, 알고리즘 해설, 기술 개념 학습 페이지",
        "백과사전의 학문적 개념, 과학 원리, 의학 생리학, 역사적 사건, 철학 이론, 문법 규칙 설명 항목",
        "Academic textbook explanation, university lecture notes, scientific theory, definitions, formulas, and exercises",
        "Educational tutorial, course syllabus, scholarly encyclopedia entry, research paper, or exam problem explanation",
        "Technical documentation, programming guide, engineering principles, or structured study reference",
        "온라인 강의 영상 설명, 개념 요약, 단원별 핵심 정리, 자격증 시험 대비 공부 내용",
        "Grammar rules, vocabulary examples, mathematical proofs, historical background, and academic analysis",
    ),
    "OFF_TASK": (
        "게임 플레이, 공략 예능, e스포츠 하이라이트, 스트리밍 방송, 롤 발로란트 스팀 게임 콘텐츠",
        "아이돌 뮤직비디오, 연예인 가십, 드라마, 영화 예고편, 예능 클립, 먹방, 브이로그, 유머 밈",
        "온라인 쇼핑몰 상품 상세 페이지, 장바구니 담기, 가격 비교, 할인 특가, 구매 후기, 배달 주문",
        "스포츠 경기 결과, 하이라이트, 순위표, 선수 이적 소식, 웹툰, 웹소설, 커뮤니티 잡담 게시판",
        "음악 플레이리스트, 노래 가사, 패션 뷰티 추천, 맛집 여행 후기, 요리 레시피, 음식 소개",
        "Gaming stream, video game gameplay, esports highlights, anime, manga, webtoon, or fiction novel",
        "Celebrity gossip, K-pop group, pop star, movie plot, TV show, comedy skit, mukbang, or lifestyle vlog",
        "Online shopping product page, add to cart, discounts, customer reviews, fashion, food recipe, or dish",
        "Sports team, league standings, athlete biography, match highlights, social media feed, or viral memes",
        "Movie trailer, TV drama cast, music album, restaurant review, or travel vlog",
    ),
    "UNCERTAIN": (
        "포털 사이트 메인 화면, 검색 결과 목록, 다양한 주제가 섞인 피드 또는 홈 화면",
        "IT 업계 최신 뉴스 기사, 스타트업 투자 소식, 신제품 출시 발표, 테크 매체 동향 리포트",
        "개발자 개인 회고, 커리어 에세이, 조직 문화 인터뷰, 행사 후기, 의견 칼럼 글",
        "웹 서비스 소개 랜딩 페이지, 요금제 안내, 로그인 화면, 대시보드, 일반 도구 설정 화면",
        "동음이의어 안내 문서, 다음을 가리킨다, 분류 목록 페이지, 여러 링크가 나열된 목차 페이지",
        "Tech industry news article, startup funding report, product launch announcement, or market trends",
        "Personal essay, career reflection, opinion column, company culture blog, or interview post",
        "Portal homepage, search results list, mixed recommendation feed, product landing page, or disambiguation page may refer to",
    ),
}


def ood_looped_moe_enabled() -> bool:
    """Allow instant rollback to raw v13 logits via AI_OOD_LOOPED_MOE_ENABLED=false."""
    raw = os.environ.get("AI_OOD_LOOPED_MOE_ENABLED", "true").strip().lower()
    return raw not in {"0", "false", "no", "off"}


def _row_l2_norm(x: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    norms = np.linalg.norm(x, axis=1, keepdims=True)
    has_vec = norms[:, 0] > 1e-6
    normalized = np.where(norms > 1e-6, x / np.maximum(norms, 1e-6), 0.0)
    return normalized.astype(np.float32, copy=False), has_vec


def anchor_features_4view(
    full_e5: np.ndarray,
    title_e5: np.ndarray,
    mid_e5: np.ndarray,
    tail_e5: np.ndarray,
    anchor_embeddings: dict[str, np.ndarray],
) -> dict[str, np.ndarray]:
    """Compute strictly topic-invariant 4-view anchor similarity features from E5 vectors."""
    fn, has_f = _row_l2_norm(full_e5)
    tn, has_t = _row_l2_norm(title_e5)
    mn, has_m = _row_l2_norm(mid_e5)
    ln, has_l = _row_l2_norm(tail_e5)

    def _cls_stats(vec: np.ndarray, cls: str) -> tuple[np.ndarray, np.ndarray]:
        sim = vec @ anchor_embeddings[cls].T
        top2 = np.sort(sim, axis=1)[:, -2:].mean(axis=1)
        mean = sim.mean(axis=1)
        return 0.5 * (top2 + mean), sim.max(axis=1)

    view_specs = ((fn, has_f, 1.0), (tn, has_t, 0.45), (mn, has_m, 0.65), (ln, has_l, 0.50))
    per_view_scores: list[np.ndarray] = []
    s_mv = np.zeros((len(fn), 3), dtype=np.float32)
    w_sum = np.zeros((len(fn), 1), dtype=np.float32)
    feat_list: list[np.ndarray] = []

    for vn, mask, weight in view_specs:
        sc3_cols = []
        mx3_cols = []
        for cls in LABELS:
            sc, mx = _cls_stats(vn, cls)
            sc3_cols.append(sc)
            mx3_cols.append(mx)
        sc3 = np.stack(sc3_cols, axis=1)
        mx3 = np.stack(mx3_cols, axis=1)
        mask_col = mask.astype(np.float32)[:, None]
        per_view_scores.append(sc3 * mask_col)
        wm = mask_col * weight
        s_mv += sc3 * wm
        w_sum += wm
        feat_list.append(sc3 - sc3.mean(axis=1, keepdims=True))
        feat_list.append((sc3[:, 0:1] - sc3[:, 1:2]) * mask_col)
        feat_list.append((sc3[:, 0:1] - sc3[:, 2:3]) * mask_col)
        feat_list.append((mx3 - mx3.mean(axis=1, keepdims=True)) * mask_col)

    s_mv = s_mv / np.maximum(w_sum, 1e-6)
    svo_mv = (s_mv[:, 0] - s_mv[:, 1]).astype(np.float32)
    anchor_mat = np.concatenate(feat_list, axis=1).astype(np.float32)
    view_tokens = np.stack(
        [pv - pv.mean(axis=1, keepdims=True) for pv in per_view_scores], axis=1
    ).astype(np.float32)
    view_masks = np.stack([has_f, has_t, has_m, has_l], axis=1).astype(np.float32)

    return {
        "anchor_mat": anchor_mat,
        "svo_mv": svo_mv,
        "view_tokens": view_tokens,
        "view_masks": view_masks,
    }


class MultiViewLoopedHead(nn.Module):
    """Weight-shared Looped Transformer refining 4 view anchor tokens + 1 structural token."""

    def __init__(self, view_dim: int = 3, struct_dim: int = 346, d_model: int = 64, n_loops: int = 3):
        super().__init__()
        self.n_loops = n_loops
        self.view_proj = nn.Sequential(nn.LayerNorm(view_dim), nn.Linear(view_dim, d_model))
        self.struct_proj = nn.Sequential(nn.LayerNorm(struct_dim), nn.Linear(struct_dim, d_model))
        self.type_emb = nn.Parameter(torch.randn(1, 5, d_model) * 0.02)
        self.step_emb = nn.Parameter(torch.randn(n_loops, 1, 1, d_model) * 0.02)
        self.loop_block = nn.TransformerEncoderLayer(
            d_model=d_model,
            nhead=4,
            dim_feedforward=d_model * 2,
            dropout=0.25,
            activation="gelu",
            batch_first=True,
        )
        self.out_norm = nn.LayerNorm(d_model)
        self.cls_head = nn.Linear(d_model, 3)

    def forward(
        self, view_feats: torch.Tensor, view_masks: torch.Tensor, struct_feat: torch.Tensor
    ) -> torch.Tensor:
        vt = self.view_proj(view_feats) * view_masks.unsqueeze(-1)
        st = self.struct_proj(struct_feat).unsqueeze(1)
        tokens = torch.cat([vt, st], dim=1) + self.type_emb
        key_pad = torch.cat(
            [view_masks < 0.5, torch.zeros((len(vt), 1), dtype=torch.bool, device=vt.device)],
            dim=1,
        )
        x = tokens
        for step in range(self.n_loops):
            x = self.loop_block(x + self.step_emb[step] + 0.25 * tokens, src_key_padding_mask=key_pad)
        active = (~key_pad).float().unsqueeze(-1)
        pooled = (x * active).sum(dim=1) / active.sum(dim=1).clamp(min=1.0)
        return self.cls_head(self.out_norm(pooled))


class OodLoopedMoeRefiner:
    """Applies S7z Zero-Base Looped MoE + Bidirectional Multi-View Guard to v13 logits."""

    def __init__(self, spec: dict[str, Any]):
        self.version = str(spec.get("version", "s7z_looped_moe_v1"))
        self.anchor_embeddings = {
            cls: spec["anchorEmbeddings"][cls].detach().cpu().numpy().astype(np.float32)
            for cls in LABELS
        }
        centroid = spec["itStudyCentroid"].detach().cpu().numpy().astype(np.float32)
        self.it_study_centroid = centroid / max(float(np.linalg.norm(centroid)), 1e-6)
        self.ood_threshold = float(spec.get("oodThreshold", 0.885))
        self.ood_width = float(spec.get("oodWidth", 0.04))
        self.moe_lambda = float(spec.get("moeLambda", 0.50))
        self.guard_pos_boost = float(spec.get("guardPosBoost", 45.0))
        self.guard_neg_boost = float(spec.get("guardNegBoost", 35.0))
        self.guard_neg_margin = float(spec.get("guardNegMargin", 0.012))

        view_dim = int(spec.get("viewDim", 3))
        struct_dim = int(spec.get("structDim", 346))
        d_model = int(spec.get("dModel", 64))
        n_loops = int(spec.get("nLoops", 3))

        self.experts: list[MultiViewLoopedHead] = []
        for state_dict in spec["expertStateDicts"]:
            expert = MultiViewLoopedHead(
                view_dim=view_dim, struct_dim=struct_dim, d_model=d_model, n_loops=n_loops
            )
            expert.load_state_dict(state_dict)
            expert.eval()
            self.experts.append(expert)

    @torch.inference_mode()
    def refine(
        self,
        v13_logits: torch.Tensor,
        matrix: np.ndarray,
        scales: list[float],
        content_sources: list[str],
    ) -> torch.Tensor:
        """Blend v13 logits with the Looped domain-invariant expert under a zero-base OOD gate."""
        if not self.experts or len(scales) < 9 or matrix.shape[1] < 9530:
            return v13_logits

        # Slice unscaled E5 view embeddings and structural blocks from the 9,530-dim feature matrix:
        # [0:768] full, [768:1536] title, [7680:7936] sources, [7936:7968] evidence,
        # [7968:8736] tail, [8736:8762] discovery, [8762:9530] middle.
        full_e5 = (matrix[:, 0:768] / float(scales[0])).astype(np.float32)
        title_e5 = (matrix[:, 768:1536] / float(scales[1])).astype(np.float32)
        sources = matrix[:, 7680:7936].astype(np.float32)
        evid_disc = np.concatenate([matrix[:, 7936:7968], matrix[:, 8736:8762]], axis=1).astype(np.float32)
        tail_e5 = (matrix[:, 7968:8736] / float(scales[6])).astype(np.float32)
        mid_e5 = (matrix[:, 8762:9530] / float(scales[8])).astype(np.float32)

        fn, _ = _row_l2_norm(full_e5)
        non_it = np.clip((self.ood_threshold - (fn @ self.it_study_centroid)) / self.ood_width, 0.0, 1.0)
        is_body = np.array(
            [1.0 if src in BODY_SOURCES else 0.5 for src in content_sources], dtype=np.float32
        )

        # Fast-path: if every item in batch is strictly inside IT manifold, return v13 untouched.
        if float(non_it.max()) <= 0.0:
            return v13_logits

        anc = anchor_features_4view(full_e5, title_e5, mid_e5, tail_e5, self.anchor_embeddings)
        vf = torch.from_numpy((anc["view_tokens"] * 20.0).astype(np.float32))
        vm = torch.from_numpy(anc["view_masks"])
        sf = torch.from_numpy(
            np.concatenate([anc["anchor_mat"] * 15.0, evid_disc, sources], axis=1).astype(np.float32)
        )

        expert_logits = sum(expert(vf, vm, sf) for expert in self.experts) / float(len(self.experts))

        gate_np = (self.moe_lambda * non_it * is_body).astype(np.float32)[:, None]
        gate = torch.from_numpy(gate_np)
        blended = (1.0 - gate) * v13_logits + gate * expert_logits

        pos = np.maximum(0.0, anc["svo_mv"]) * non_it * is_body
        neg = np.maximum(0.0, -anc["svo_mv"] - self.guard_neg_margin) * non_it * is_body
        delta = np.zeros((len(full_e5), 3), dtype=np.float32)
        shift = self.guard_pos_boost * pos - self.guard_neg_boost * neg
        delta[:, 0] = shift
        delta[:, 1] = -shift
        return blended + torch.from_numpy(delta)
