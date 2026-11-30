package com.capstone.backend.auth;

import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.capstone.backend.common.api.RequestIdFilter;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/** 설정을 켜지 않은 서버에서는 티켓 교환이 항상 401이다(#508). */
@SpringBootTest
@ActiveProfiles({"local", "test"})
class DemoLoginDisabledApiTests {
  @Autowired private WebApplicationContext context;

  @Test
  void exchangeIsRejectedByDefault() throws Exception {
    MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
        .addFilters(new RequestIdFilter()).build()
        .perform(post("/api/v1/auth/demo/exchange").contentType(MediaType.APPLICATION_JSON)
            .content("{\"ticket\":\"" + "y".repeat(43) + "\",\"device\":{\"installationId\":"
                + "\"booth\",\"deviceName\":\"부스 Mac\",\"platform\":\"MACOS\"}}"))
        .andExpect(status().isUnauthorized());
  }
}
