package com.capstone.backend.report.dto;

import java.util.List;

/**
 * 최근 기간 누적 패턴이다(#420). 개별 세션 ID·목표 원문·화면 정보 없이 집계값만 담는다.
 * {@code judgedMs}는 관련+무관 판정 시간이며 판단 보류·분석 안 됨·멈춤 시간은 넣지 않는다.
 */
public record PatternResponse(long sessionCount, List<TimeSlot> timeSlots,
    List<GoalType> goalTypes, List<Long> firstOffTaskMs, List<Long> previousFirstOffTaskMs) {

  /** weekday 월=1~일=7, slot 0~6은 0–6·6–9·9–12·12–15·15–18·18–21·21–24시다. */
  public record TimeSlot(int weekday, int slot, long relatedMs, long judgedMs) {}

  /** 서버가 분류한 할 일 종류별 합계다. 아직 분류가 없어 빈 배열로 내려간다. */
  public record GoalType(String label, long relatedMs, long judgedMs) {}
}
