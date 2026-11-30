package com.capstone.backend.auth.controller;

import com.capstone.backend.auth.dto.AuthDtos.DemoExchangeRequest;
import com.capstone.backend.auth.dto.AuthDtos.GoogleExchangeRequest;
import com.capstone.backend.auth.dto.AuthDtos.Identity;
import com.capstone.backend.auth.dto.AuthDtos.LoginResponse;
import com.capstone.backend.auth.security.FocusOnPrincipal;
import com.capstone.backend.auth.service.AuthRateLimiter;
import com.capstone.backend.auth.service.LoginService;
import com.capstone.backend.auth.service.RedirectUriValidator;
import com.capstone.backend.common.api.ApiResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirements;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Desktop의 Google 교환과 인증 사용자 조회 API다. */
@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {
  private final LoginService login;
  private final AuthRateLimiter limits;

  /** 공통 한도와 로그인 사용 사례를 연결한다. */
  public AuthController(LoginService login, AuthRateLimiter limits) {
    this.login = login;
    this.limits = limits;
  }

  /** state 검증은 Desktop이 수행하며 서버는 code·PKCE·redirect URI를 검증한다. */
  @PostMapping("/google/exchange")
  @Operation(summary = "Desktop Google code + PKCE 교환",
      description = "Bearer 불필요. 로컬 PKCE 도구로 준비한 미사용 code와 동일 redirectUri를 보냅니다.")
  @SecurityRequirements
  @ResponseStatus(HttpStatus.CREATED)
  public ApiResponse<LoginResponse> exchange(@Valid @RequestBody GoogleExchangeRequest body,
      HttpServletRequest request) {
    RedirectUriValidator.validate(body.redirectUri());
    limits.checkGoogleLogin(request.getRemoteAddr(), body.device().installationId());
    return ApiResponse.of(login.exchange(body));
  }

  /** 부스 Mac의 1회용 티켓을 시연 계정의 Desktop token으로 바꾼다(#508). */
  @PostMapping("/demo/exchange")
  @Operation(summary = "시연 계정 1회용 티켓 교환",
      description = "Bearer 불필요. 서버에서 시연 로그인을 켠 동안에만 동작합니다.")
  @SecurityRequirements
  @ResponseStatus(HttpStatus.CREATED)
  public ApiResponse<LoginResponse> demoExchange(@Valid @RequestBody DemoExchangeRequest body,
      HttpServletRequest request) {
    limits.checkDemoLogin(request.getRemoteAddr());
    return ApiResponse.of(login.exchangeDemo(body));
  }

  /** userId query 없이 검증된 요청 주체의 정보만 반환한다. */
  @GetMapping("/me")
  @Operation(summary = "현재 인증된 사용자·기기 조회")
  public ApiResponse<Identity> me(@AuthenticationPrincipal FocusOnPrincipal principal) {
    return ApiResponse.of(login.me(principal));
  }
}
