import { describe, expect, it } from "vitest";
import type { InferenceConfig } from "../types";
import {
  getInferenceConfigError,
  INFERENCE_LIMITS,
  normalizeConfigNumber,
} from "./inferenceConfig";

const validConfig: InferenceConfig = {
  baseUrl: "http://127.0.0.1:1234/v1",
  apiKey: "",
  endpoint: "responses",
  model: "test-model",
  timeoutMs: 120_000,
  temperature: 0.2,
  maxOutputTokens: 1_024,
  reasoningEffort: "medium",
  maxRetries: 1,
  stopOnError: false,
  limitRows: false,
  rowLimit: 10,
};

describe("inference configuration", () => {
  it("clamps and rounds bounded integer inputs", () => {
    expect(
      normalizeConfigNumber(99.8, 1, INFERENCE_LIMITS.maxRetries, true),
    ).toBe(10);
  });

  it("allows an empty model for servers that select their own default", () => {
    expect(getInferenceConfigError({ ...validConfig, model: "" })).toBe("");
  });

  it("rejects invalid run-boundary values", () => {
    expect(
      getInferenceConfigError({ ...validConfig, maxRetries: 11 }),
    ).toContain("between 0 and 10");
  });
});
