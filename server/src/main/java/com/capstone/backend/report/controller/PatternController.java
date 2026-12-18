package com.capstone.backend.report.controller;

import com.capstone.backend.auth.security.DeviceHeaderValidator;
import com.capstone.backend.auth.security.FocusOnPrincipal;
import com.capstone.backend.common.api.ApiResponse;
import com.capstone.backend.report.dto.PatternResponse;
import com.capstone.backend.report.service.PatternService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 최근 기간 누적 패턴을 제공한다(#420). */
@RestController
@RequiredArgsConstructor
@Tag(name = "리포트")
@SecurityRequirement(name = "focusOnBearer")
public class PatternController {
  private final PatternService patterns;

  /** 진행 중 세션은 넣지 않는다. */
  @GetMapping("/api/v1/reports/patterns")
  @Operation(summary = "누적 패턴 조회",
      description = "Desktop 전용. days=7|30, timeZone=IANA 시간대 필수. 종료 회차 수, 요일·시간대별 "
          + "관련/판정 시간, 현재·이전 기간 첫 이탈 활성 경과 표본(최근 최대 10회)입니다.")
  public ApiResponse<PatternResponse> patterns(
      @AuthenticationPrincipal FocusOnPrincipal principal,
      @RequestParam String days, @RequestParam String timeZone,
      @RequestHeader(value = "X-Device-Id", required = false) String deviceId) {
    DeviceHeaderValidator.require(deviceId, principal);
    return ApiResponse.of(patterns.patterns(principal, parseDays(days), timeZone));
  }

  private static int parseDays(String value) {
    return switch (value) {
      case "7" -> 7;
      case "30" -> 30;
      default -> -1;
    };
  }
}
