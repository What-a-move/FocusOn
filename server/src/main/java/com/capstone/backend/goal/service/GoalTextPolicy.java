package com.capstone.backend.goal.service;

import java.util.regex.Pattern;

/** 신규 목표 문구에 적용하는 Desktop 결정 055의 언어별 길이 기준. */
final class GoalTextPolicy {
  private static final Pattern HANGUL =
      Pattern.compile("[\\uAC00-\\uD7A3\\u1100-\\u11FF\\u3130-\\u318F]");
  private static final Pattern ASCII_LETTER = Pattern.compile("[A-Za-z]");
  private static final int MIN_LENGTH = 2;
  private static final int DEFAULT_MAX_LENGTH = 40;
  private static final int ENGLISH_MAX_LENGTH = 100;

  private GoalTextPolicy() {
  }

  static boolean isValid(String text) {
    boolean english = ASCII_LETTER.matcher(text).find() && !HANGUL.matcher(text).find();
    int maxLength = english ? ENGLISH_MAX_LENGTH : DEFAULT_MAX_LENGTH;
    int length = text.codePointCount(0, text.length());
    return length >= MIN_LENGTH && length <= maxLength;
  }
}
