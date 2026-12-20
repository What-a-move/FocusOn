package com.capstone.backend.goal.service;

import java.io.IOException;
import java.net.ConnectException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Flow;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicReference;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** 인증 계약이 정해지기 전 로컬 AI 내부 API와 통신한다. */
@Component
public class GoalAiClient {
  private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(3);
  /** 헤더와 본문 수신을 합친 호출 1회의 전체 deadline이다. 재시도 포함 최악 시간은 호출부가 계산한다. */
  private static final Duration REQUEST_DEADLINE = Duration.ofSeconds(18);
  private static final int MAX_RESPONSE_BYTES = 65_536;
  private static final Set<String> ALLOWED_HOSTS =
      Set.of("localhost", "127.0.0.1", "host.docker.internal");
  private final ObjectMapper mapper;
  private final HttpClient client;
  private final URI endpointBase;
  private final String key;

  /** 로컬 서버 주소와 분석 AI와 공유하는 서버 전용 키를 환경 설정에서만 읽는다. */
  public GoalAiClient(ObjectMapper mapper, @Value("${focuson.goal-ai.base-url:}") String baseUrl,
      @Value("${focuson.goal-ai.api-key:}") String key) {
    this.mapper = mapper;
    this.key = key;
    // 잘못된 주소는 요청 시점이 아니라 시작 시 거절한다. 빈 주소는 AI 미사용(UNAVAILABLE)이다.
    this.endpointBase = baseUrl == null || baseUrl.isBlank() ? null : validatedBase(baseUrl);
    // 기본 HTTP/2 업그레이드(Upgrade: h2c)를 보내면 uvicorn이 본문을 버리고 422로 응답한다.
    this.client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
        .connectTimeout(CONNECT_TIMEOUT).build();
  }

  /** 내부 계약의 요청을 전송하고 결과를 파싱한다. 재시도는 호출 서비스가 담당한다. */
  public JsonNode clarify(Map<String, Object> body) {
    return request("/internal/v1/goals/clarify", body);
  }

  /** 명확성 재검사 없이 확정된 목표만 확장한다. */
  public JsonNode profile(String goalText, String locale) {
    return request("/internal/v1/goals/profile", Map.of("goalText", goalText, "locale", locale));
  }

  private JsonNode request(String path, Map<String, Object> body) {
    if (key.isBlank() || endpointBase == null) {
      throw new GoalAiException(Failure.UNAVAILABLE, false);
    }
    URI target = endpointBase.resolve(path);
    var builder = HttpRequest.newBuilder(target).timeout(REQUEST_DEADLINE)
        .header("Authorization", "Bearer " + key).header("Content-Type", "application/json")
        .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body),
            StandardCharsets.UTF_8));
    String trace = MDC.get("traceId");
    if (trace != null && trace.matches("[A-Za-z0-9-]{8,64}")) {
      builder.header("X-Trace-Id", trace);
    }
    CompletableFuture<HttpResponse<byte[]>> pending = null;
    try {
      // request timeout은 본문 stall을 제한하지 못하므로 헤더·본문 전체에 하나의 deadline을 둔다.
      pending = client.sendAsync(builder.build(),
          info -> new BoundedBodySubscriber(MAX_RESPONSE_BYTES));
      var response = pending.get(REQUEST_DEADLINE.toSeconds(), TimeUnit.SECONDS);
      byte[] bytes = response.body();
      if (bytes == null) {
        throw new GoalAiException(Failure.INVALID_RESPONSE, false);
      }
      if (response.statusCode() == 504) {
        throw new GoalAiException(Failure.TIMEOUT, true);
      }
      if (response.statusCode() == 502 || response.statusCode() == 503) {
        boolean retryable;
        try {
          retryable = mapper.readTree(bytes).path("retryable").asBoolean(false);
        } catch (RuntimeException exception) {
          retryable = false;
        }
        throw new GoalAiException(Failure.UNAVAILABLE, retryable);
      }
      if (response.statusCode() != 200) {
        throw new GoalAiException(Failure.INVALID_RESPONSE, false);
      }
      try {
        return mapper.readTree(bytes);
      } catch (RuntimeException exception) {
        throw new GoalAiException(Failure.INVALID_RESPONSE, false);
      }
    } catch (TimeoutException exception) {
      throw new GoalAiException(Failure.TIMEOUT, true);
    } catch (ExecutionException exception) {
      Throwable cause = exception.getCause();
      if (cause instanceof BodyTooLargeException) {
        throw new GoalAiException(Failure.INVALID_RESPONSE, false);
      }
      if (cause instanceof HttpTimeoutException) {
        throw new GoalAiException(Failure.TIMEOUT, true);
      }
      throw new GoalAiException(Failure.UNAVAILABLE, true);
    } catch (InterruptedException exception) {
      Thread.currentThread().interrupt();
      throw new GoalAiException(Failure.UNAVAILABLE, false);
    } finally {
      if (pending != null && !pending.isDone()) {
        pending.cancel(true);
      }
    }
  }

  /**
   * AI 주소는 SSRF를 막기 위해 고정된 호스트 이름만 허용한다. 로컬 실행은 루프백, Docker 실행은
   * compose의 {@code extra_hosts}로 호스트 게이트웨이에 연결되는 {@code host.docker.internal}이다.
   */
  private static URI validatedBase(String baseUrl) {
    try {
      URI base = URI.create(baseUrl);
      if (!"http".equals(base.getScheme()) || base.getUserInfo() != null
          || !ALLOWED_HOSTS.contains(base.getHost())
          || base.getQuery() != null || base.getFragment() != null
          || !(base.getPath().isEmpty() || "/".equals(base.getPath()))) {
        throw new IllegalArgumentException();
      }
      return base;
    } catch (IllegalArgumentException exception) {
      throw new IllegalStateException("focuson.goal-ai.base-url must be a fixed local AI origin");
    }
  }

  private static final class BodyTooLargeException extends IOException {
    private BodyTooLargeException() {
      super("Goal AI response too large");
    }
  }

  /** 상한을 넘기면 즉시 구독을 취소하고 실패시키는 본문 수집기다. */
  private static final class BoundedBodySubscriber implements HttpResponse.BodySubscriber<byte[]> {
    private final int limit;
    private final java.io.ByteArrayOutputStream buffer = new java.io.ByteArrayOutputStream();
    private final CompletableFuture<byte[]> result = new CompletableFuture<>();
    private final AtomicReference<Flow.Subscription> subscription = new AtomicReference<>();

    private BoundedBodySubscriber(int limit) {
      this.limit = limit;
    }

    @Override
    public CompletionStage<byte[]> getBody() {
      return result;
    }

    @Override
    public void onSubscribe(Flow.Subscription value) {
      subscription.set(value);
      value.request(Long.MAX_VALUE);
    }

    @Override
    public void onNext(List<ByteBuffer> items) {
      for (ByteBuffer item : items) {
        if (buffer.size() + item.remaining() > limit) {
          subscription.get().cancel();
          result.completeExceptionally(new BodyTooLargeException());
          return;
        }
        byte[] chunk = new byte[item.remaining()];
        item.get(chunk);
        buffer.write(chunk, 0, chunk.length);
      }
    }

    @Override
    public void onError(Throwable throwable) {
      result.completeExceptionally(throwable);
    }

    @Override
    public void onComplete() {
      result.complete(buffer.toByteArray());
    }
  }

  /** 외부 실패를 원문 없이 분류한다. */
  public enum Failure { UNAVAILABLE, TIMEOUT, INVALID_RESPONSE }

  /** AI 요청의 안전한 실패 정보다. */
  public static final class GoalAiException extends RuntimeException {
    private final Failure failure;
    private final boolean retryable;

    private GoalAiException(Failure failure, boolean retryable) {
      super("Goal AI request failed");
      this.failure = failure;
      this.retryable = retryable;
    }

    /** 호출 실패 유형을 반환한다. */
    public Failure failure() {
      return failure;
    }

    /** 동일 요청 재시도가 가능한지 반환한다. */
    public boolean retryable() {
      return retryable;
    }
  }
}
