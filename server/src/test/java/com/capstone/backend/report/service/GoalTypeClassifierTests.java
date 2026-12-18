package com.capstone.backend.report.service;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class GoalTypeClassifierTests {
  @ParameterizedTest
  @CsvSource({
      "백준 문제 풀기,문제 풀이", "코딩 테스트 대비,문제 풀이", "운영체제 강의 듣기,강의·영상",
      "React 문서 읽기,읽기·정리", "네트워크 3장 정리,읽기·정리", "로그인 API 구현,코딩",
      "Spring Security 공부,코딩", "캡스톤 발표 준비,기타", "rapid 연습,기타", "토익 단어,기타"
  })
  void classifiesByActionBeforeTechnology(String goal, String label) {
    assertEquals(label, GoalTypeClassifier.classify(goal));
  }
}
