package com.capstone.backend.report.service;

import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * 할 일 문장의 단어로 종류를 정하는 고정 규칙이다(#478). 저장하거나 외부로 보내지 않고 조회할 때만
 * 쓰며, 응답에는 아래 고정 이름만 나간다. 여러 규칙이 맞으면 목록의 앞 규칙이 이긴다. 하는 일(풀기·
 * 듣기·읽기)이 기술 이름보다 앞선다. 예: 「React 문서 읽기」는 읽기·정리다.
 */
final class GoalTypeClassifier {
  static final String OTHER = "기타";

  private static final List<Rule> RULES = List.of(
      rule("문제 풀이", "문제|풀이|풀기|백준|코테|코딩\\s*테스트|기출|퀴즈|leetcode"),
      rule("강의·영상", "강의|인강|영상|시청|수강|듣기|\\blecture\\b"),
      rule("읽기·정리", "읽|정리|요약|복습|필기|노트|독서|문서|교재|암기"),
      rule("코딩", "코딩|개발|구현|코드|버그|리팩터|리팩토|프로그래밍|배포|서버|알고리즘"
          + "|\\b(api|react|spring|java|javascript|typescript|python|swift|sql|git)\\b"));

  private GoalTypeClassifier() {}

  static String classify(String goalText) {
    if (goalText == null) {
      return OTHER;
    }
    String text = goalText.toLowerCase(Locale.ROOT);
    return RULES.stream().filter(rule -> rule.pattern().matcher(text).find())
        .map(Rule::label).findFirst().orElse(OTHER);
  }

  private static Rule rule(String label, String words) {
    return new Rule(label, Pattern.compile(words));
  }

  private record Rule(String label, Pattern pattern) {}
}
