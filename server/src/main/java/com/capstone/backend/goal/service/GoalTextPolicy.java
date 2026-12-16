package com.capstone.backend.goal.service;

import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** 신규 목표 문구에 적용하는 Desktop 결정 055의 언어별 길이 기준. */
@Component
final class GoalTextPolicy {
  private static final Pattern HANGUL = Pattern.compile("\\p{IsHangul}");
  private static final Pattern ASCII_LETTER = Pattern.compile("[A-Za-z]");
  private static final int MIN_LENGTH = 2;
  private static final int DEFAULT_MAX_LENGTH = 40;
  private static final int ENGLISH_MAX_LENGTH = 100;
  private final boolean englishGoals100Enabled;

  GoalTextPolicy(
      @Value("${focuson.goal.english-goals-100-enabled}") boolean englishGoals100Enabled) {
    this.englishGoals100Enabled = englishGoals100Enabled;
  }

  boolean isValid(String text) {
    boolean longEnglishAllowed = englishGoals100Enabled && ASCII_LETTER.matcher(text).find()
        && !HANGUL.matcher(text).find();
    int maxLength = longEnglishAllowed ? ENGLISH_MAX_LENGTH : DEFAULT_MAX_LENGTH;
    int length = text.codePointCount(0, text.length());
    return length >= MIN_LENGTH && length <= maxLength;
  }
}
