package com.capstone.backend.report.service;

import com.capstone.backend.intervention.service.RequiredConsentWithdrawal;
import com.capstone.backend.report.dto.LearningSummaryResponse.Status;
import com.capstone.backend.report.persistence.LearningReviewEvidenceRepository;
import com.capstone.backend.report.persistence.LearningSummaryRepository;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 필수 동의를 철회하면 저장된 학습 정리 근거를 바로 지운다(팀 결정 2026-11-29).
 * 동의 저장과 같은 transaction에서 지워 철회가 기록되면 근거도 함께 사라진다.
 */
@Component
@RequiredArgsConstructor
public class LearningEvidenceConsentListener {
  private final LearningReviewEvidenceRepository evidences;
  private final LearningSummaryRepository summaries;

  /**
   * 이미 만든 학습 정리는 세션 보관 기준(1년)을 따르고 근거만 지운다. 아직 끝나지 않은 정리는
   * 근거 부족으로 닫아, 철회 전에 근거를 읽어 간 진행 중 시도가 READY를 저장하지 못하게 한다.
   */
  @EventListener
  @Transactional(propagation = Propagation.MANDATORY)
  public void withdrawn(RequiredConsentWithdrawal event) {
    evidences.deleteByUserId(event.userId());
    summaries.closeOpenForUser(event.userId(), List.of(Status.QUEUED, Status.GENERATING),
        Status.INSUFFICIENT_DATA, event.withdrawnAt());
  }
}
