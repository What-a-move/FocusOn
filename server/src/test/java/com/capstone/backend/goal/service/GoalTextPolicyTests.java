package com.capstone.backend.goal.service;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class GoalTextPolicyTests {
  @Test
  void englishGoalsStayAtFortyWhileNewAiContractIsDisabled() {
    var policy = new GoalTextPolicy(false);
    assertTrue(policy.isValid("a".repeat(40)));
    assertFalse(policy.isValid("a".repeat(41)));
  }
}
