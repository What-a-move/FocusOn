package com.capstone.backend.common.api;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Collections;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.ObjectMapper;

/**
 * 최소 앱 버전보다 낮은 Desktop 요청을 426으로 거절한다.
 *
 * <p>RequestIdFilter 다음, Spring Security(-100) 앞에서 실행해 만료된 토큰의 옛 앱도 업데이트 안내를 받는다.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
public class AppVersionFilter extends OncePerRequestFilter {
  public static final String VERSION_HEADER = "X-FocusOn-App-Version";
  private static final Pattern VERSION = Pattern.compile("^(\\d{1,6})\\.(\\d{1,6})\\.(\\d{1,6})$");

  private final ObjectMapper json;
  private final String minimumText;
  private final int[] minimum;

  /** 최소 버전 설정을 읽고, 값이 있으나 형식이 틀리면 시작 시 실패한다. */
  public AppVersionFilter(ObjectMapper json,
      @Value("${focuson.app.minimum-version:}") String minimumVersion) {
    this.json = json;
    String configured = minimumVersion == null ? "" : minimumVersion.strip();
    if (configured.isEmpty()) {
      this.minimumText = null;
      this.minimum = null;
      return;
    }
    int[] parsed = parse(configured);
    if (parsed == null) {
      // 요청마다 500을 내지 않도록 잘못된 설정은 기동 시점에 막는다.
      throw new IllegalStateException("focuson.app.minimum-version must be MAJOR.MINOR.PATCH");
    }
    this.minimumText = configured;
    this.minimum = parsed;
  }

  @Override
  protected boolean shouldNotFilter(HttpServletRequest request) {
    if (minimum == null) {
      return true;
    }
    String path = request.getServletPath();
    if (!path.startsWith("/api/v1/")) {
      return true;
    }
    String method = request.getMethod();
    // CORS preflight와 오래된 앱도 해야 하는 로그아웃·계정 삭제는 검사하지 않는다.
    // 토큰 갱신도 열어 둔다. 만료된 access token으로는 로그아웃·삭제를 못 하기 때문이다.
    // 갱신한 토큰으로도 그 밖의 API는 계속 426이므로 차단 효과는 줄지 않는다.
    return "OPTIONS".equals(method)
        || ("POST".equals(method) && path.equals("/api/v1/auth/refresh"))
        || ("POST".equals(method) && path.equals("/api/v1/auth/logout"))
        || ("DELETE".equals(method) && path.equals("/api/v1/users/me"));
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    var headers = Collections.list(request.getHeaders(VERSION_HEADER));
    // 헤더가 없거나 둘 이상이거나 형식이 틀리면 헤더 이전 앱·Extension 보호를 위해 통과시킨다.
    int[] actual = headers.size() == 1 ? parse(headers.getFirst()) : null;
    if (actual == null || compare(actual, minimum) >= 0) {
      chain.doFilter(request, response);
      return;
    }
    var code = ApiErrorCode.APP_UPDATE_REQUIRED;
    request.setAttribute(RequestIdFilter.ERROR_CODE_ATTRIBUTE, code);
    request.setAttribute(RequestIdFilter.ERROR_STAGE_ATTRIBUTE, SafeApiLog.Stage.REQUEST);
    response.setStatus(code.status().value());
    response.setContentType("application/json");
    response.setCharacterEncoding("UTF-8");
    json.writeValue(response.getOutputStream(), ApiErrorResponse.of(code, null,
        RequestIdFilter.from(request), Map.of("minimumAppVersion", minimumText)));
  }

  private static int[] parse(String value) {
    Matcher matcher = VERSION.matcher(value);
    if (!matcher.matches()) {
      return null;
    }
    return new int[] {Integer.parseInt(matcher.group(1)), Integer.parseInt(matcher.group(2)),
        Integer.parseInt(matcher.group(3))};
  }

  private static int compare(int[] left, int[] right) {
    for (int i = 0; i < 3; i++) {
      if (left[i] != right[i]) {
        return Integer.compare(left[i], right[i]);
      }
    }
    return 0;
  }
}
