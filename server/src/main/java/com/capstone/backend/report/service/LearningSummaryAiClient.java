package com.capstone.backend.report.service;

import com.capstone.backend.report.dto.LearningSummaryResponse.KeyConcept;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.function.Supplier;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * AI 내부 학습 정리 API를 호출한다. 모델 호출은 AI가 담당하고 서버는 고정 입력만 보낸다.
 * 분석 AI와 같은 서비스 origin·서버 전용 키를 사용한다. 형식은 AI PR #414의
 * `POST /internal/v1/learning-summaries`를 따른다(#416). AI는 정의 밖 필드를 거절한다.
 */
@Component
public class LearningSummaryAiClient {
  static final Duration TIMEOUT = Duration.ofSeconds(20);
  private static final int MAX_RESPONSE_BYTES = 16_384;
  /** AI가 근거 부족(동의 없음·유효 근거 2개 미만)으로 정리하지 않았다. 재시도하지 않는다. */
  public static final String INSUFFICIENT_DATA = "AI_INSUFFICIENT_DATA";
  /** AI가 입력 형식을 거절했다(422). 재시도하지 않는다. */
  public static final String INVALID_INPUT = "AI_INVALID_INPUT";
  private final ObjectMapper mapper;
  private final URI endpoint;
  private final String key;
  private final HttpClient http;
  private final Duration timeout;

  /** 설정이 비어 있으면 호출하지 않고 실패로 처리한다. 잘못된 주소는 시작 시 거절한다. */
  @Autowired
  public LearningSummaryAiClient(ObjectMapper mapper,
      @Value("${focuson.analysis.ai-url:}") String baseUrl,
      @Value("${focuson.analysis.api-key:}") String key) {
    this(mapper, baseUrl, key, TIMEOUT);
  }

  /** 테스트가 짧은 마감 시간으로 만든다. */
  LearningSummaryAiClient(ObjectMapper mapper, String baseUrl, String key, Duration timeout) {
    this.mapper = mapper;
    this.timeout = timeout;
    this.key = key;
    this.endpoint = endpoint(baseUrl);
    // uvicorn은 h2c 업그레이드 요청의 본문을 버리므로 HTTP/1.1로 고정한다.
    this.http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
        .connectTimeout(Duration.ofSeconds(3)).followRedirects(HttpClient.Redirect.NEVER).build();
  }

  /** 근거 한 건의 내부 전송 형식이다. 화면 원문·URL은 담지 않는다. */
  public record Evidence(String concept, String observation) {}

  /** AI가 돌려준 정리 후보다. 저장 전 서버가 다시 검증한다. */
  public record Draft(String overview, List<KeyConcept> keyConcepts, String nextStartPrompt,
      String modelVersion) {}

  /** 호출·응답 실패는 원문 없이 이 예외로만 알린다. 테스트 대역도 같은 코드를 쓴다. */
  public static final class AiFailure extends RuntimeException {
    private final String code;

    /** 원문 없이 고정 오류 코드만 담는다. */
    public AiFailure(String code) {
      super("Learning summary AI failed");
      this.code = code;
    }

    /** 저장할 고정 오류 코드다. */
    public String code() {
      return code;
    }
  }

  /** HTTP 요청의 응답 대기와 중단을 분리한다. */
  public record PendingDraft(Supplier<Draft> reader, Runnable cancellation) {
    /** HTTP 응답을 원래 요청의 마감까지 기다린다. */
    public Draft await() {
      return reader.get();
    }

    void cancel() {
      cancellation.run();
    }
  }

  /** HTTP 요청을 제출하고, 잠금 해제 뒤 기다릴 응답을 반환한다. */
  public PendingDraft submit(long sessionId, String goalSnapshot,
      List<Evidence> evidences, String traceId) {
    if (endpoint == null || key.isBlank()) {
      throw new AiFailure("AI_NOT_CONFIGURED");
    }
    // Worker가 사용자 잠금 아래 필수 동의를 확인한 뒤 요청을 제출한다.
    var body = Map.of("sessionId", Long.toString(sessionId), "goalSnapshot", goalSnapshot,
        "recordConsent", true, "reviewEvidence", evidences);
    // 마감은 헤더뿐 아니라 본문을 다 읽을 때까지 적용한다. HttpRequest.timeout은 헤더를 받으면
    // 끝나므로, AI가 헤더만 보내고 본문을 멈추면 단일 worker 스레드가 영영 막힌다.
    long deadline = System.nanoTime() + timeout.toNanos();
    var builder = HttpRequest.newBuilder(endpoint).timeout(timeout)
        .header("Authorization", "Bearer " + key).header("Content-Type", "application/json")
        .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body),
            StandardCharsets.UTF_8));
    if (traceId != null) {
      builder.header("X-Trace-Id", traceId);
    }
    var exchange = http.sendAsync(builder.build(), HttpResponse.BodyHandlers.ofInputStream());
    return new PendingDraft(() -> awaitResponse(exchange, deadline), () -> {
      exchange.thenAcceptAsync(response -> closeQuietly(response.body()));
      exchange.cancel(true);
    });
  }

  private Draft awaitResponse(CompletableFuture<HttpResponse<InputStream>> exchange,
      long deadline) {
    HttpResponse<InputStream> response;
    try {
      response = exchange.get(remaining(deadline), TimeUnit.NANOSECONDS);
    } catch (TimeoutException exception) {
      exchange.cancel(true);
      throw new AiFailure("AI_TIMEOUT");
    } catch (ExecutionException exception) {
      throw new AiFailure(exception.getCause() instanceof java.net.http.HttpTimeoutException
          ? "AI_TIMEOUT" : "AI_UNAVAILABLE");
    } catch (InterruptedException exception) {
      exchange.cancel(true);
      Thread.currentThread().interrupt();
      throw new AiFailure("AI_UNAVAILABLE");
    }
    byte[] bytes;
    try (var stream = response.body()) {
      bytes = readWithin(stream, deadline);
    } catch (java.io.IOException exception) {
      throw new AiFailure("AI_INVALID_RESPONSE");
    }
    if (response.statusCode() == 422) {
      // 입력 형식 문제는 다시 보내도 같으므로 worker가 재시도하지 않는다.
      throw new AiFailure(INVALID_INPUT);
    }
    if (response.statusCode() != 200) {
      throw new AiFailure("AI_STATUS");
    }
    if (bytes.length > MAX_RESPONSE_BYTES) {
      throw new AiFailure("AI_INVALID_RESPONSE");
    }
    try {
      return parse(mapper.readTree(bytes));
    } catch (RuntimeException exception) {
      if (exception instanceof AiFailure failure) {
        throw failure;
      }
      // 응답·파서 예외 메시지에 모델 출력이 섞일 수 있어 고정 코드만 남긴다.
      throw new AiFailure("AI_INVALID_RESPONSE");
    }
  }

  /**
   * 본문을 최대 크기+1바이트까지 마감 안에 읽는다. 마감을 넘기면 읽는 스레드를 깨우고 스트림을
   * 닫아 연결을 버린다. 크기 제한은 그대로 유지한다.
   */
  private static byte[] readWithin(InputStream stream, long deadline) {
    var result = new CompletableFuture<byte[]>();
    Thread reader = Thread.ofVirtual().name("learning-summary-ai-body").start(() -> {
      try {
        result.complete(stream.readNBytes(MAX_RESPONSE_BYTES + 1));
      } catch (Throwable failure) {
        result.completeExceptionally(failure);
      }
    });
    try {
      return result.get(remaining(deadline), TimeUnit.NANOSECONDS);
    } catch (TimeoutException exception) {
      reader.interrupt();
      closeQuietly(stream);
      throw new AiFailure("AI_TIMEOUT");
    } catch (ExecutionException exception) {
      throw new AiFailure("AI_INVALID_RESPONSE");
    } catch (InterruptedException exception) {
      reader.interrupt();
      closeQuietly(stream);
      Thread.currentThread().interrupt();
      throw new AiFailure("AI_UNAVAILABLE");
    }
  }

  private static long remaining(long deadline) {
    return Math.max(0, deadline - System.nanoTime());
  }

  private static void closeQuietly(InputStream stream) {
    try {
      stream.close();
    } catch (java.io.IOException | RuntimeException ignored) {
      // 이미 실패로 처리했으므로 닫기 실패는 무시한다.
    }
  }

  private static Draft parse(JsonNode value) {
    String status = value.path("status").isString() ? value.path("status").asString() : "";
    if ("INSUFFICIENT_DATA".equals(status)) {
      throw new AiFailure(INSUFFICIENT_DATA);
    }
    JsonNode root = value.path("summary");
    if (!"READY".equals(status) || !root.isObject()) {
      throw new AiFailure("AI_INVALID_RESPONSE");
    }
    if (!root.path("overview").isString() || !root.path("nextStartPrompt").isString()
        || !root.path("keyConcepts").isArray()) {
      throw new AiFailure("AI_INVALID_RESPONSE");
    }
    List<KeyConcept> concepts = new ArrayList<>();
    for (JsonNode item : root.path("keyConcepts")) {
      if (!item.path("name").isString() || !item.path("briefExplanation").isString()
          || !(item.path("sessionEvidence").isString() || item.path("sessionEvidence").isNull()
              || item.path("sessionEvidence").isMissingNode())) {
        throw new AiFailure("AI_INVALID_RESPONSE");
      }
      concepts.add(new KeyConcept(item.path("name").asString(),
          item.path("briefExplanation").asString(),
          item.path("sessionEvidence").isString() ? item.path("sessionEvidence").asString()
              : null));
    }
    String model = value.path("modelVersion").isString() ? value.path("modelVersion").asString()
        : null;
    return new Draft(root.path("overview").asString(), concepts,
        root.path("nextStartPrompt").asString(), model);
  }

  private static URI endpoint(String baseUrl) {
    if (baseUrl == null || baseUrl.isBlank()) {
      return null;
    }
    URI base = URI.create(baseUrl);
    if (!("http".equals(base.getScheme()) || "https".equals(base.getScheme()))
        || base.getHost() == null || base.getUserInfo() != null || base.getQuery() != null
        || base.getFragment() != null
        || !(base.getPath().isEmpty() || base.getPath().equals("/"))) {
      throw new IllegalArgumentException("AI_ANALYSIS_URL must be an HTTP service origin");
    }
    return base.resolve("/internal/v1/learning-summaries");
  }
}
