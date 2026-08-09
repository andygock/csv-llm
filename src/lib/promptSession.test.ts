import { describe, expect, it } from "vitest";
import type { InferenceConfig } from "../types";
import {
  isPromptBundleError,
  parsePromptBundleText,
  serializePromptBundle,
} from "./promptSession";

const config: InferenceConfig = {
  baseUrl: "http://127.0.0.1:1234/v1",
  apiKey: "super-secret",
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

describe("prompt session bundles", () => {
  it("never serializes the API key", () => {
    const serialized = serializePromptBundle(
      config,
      "system",
      "{{selected_labelled}}",
      "blank",
      "labelled-lines",
      ["Name"],
    );
    const parsed = JSON.parse(serialized) as Record<string, unknown>;

    expect(serialized).not.toContain(config.apiKey);
    expect(parsed.config).not.toHaveProperty("apiKey");
  });

  it("rejects unsupported endpoints and unsafe retry counts", () => {
    const root = JSON.parse(
      serializePromptBundle(
        config,
        "system",
        "template",
        "blank",
        "labelled-lines",
        [],
      ),
    ) as Record<string, unknown>;
    root.config = {
      ...(root.config as Record<string, unknown>),
      endpoint: "unexpected/path",
      maxRetries: 100_000,
    };

    const result = parsePromptBundleText(JSON.stringify(root));
    expect(isPromptBundleError(result)).toBe(true);
  });

  it("ignores keys from legacy session files", () => {
    const root = JSON.parse(
      serializePromptBundle(
        config,
        "system",
        "template",
        "blank",
        "labelled-lines",
        [],
      ),
    ) as Record<string, unknown>;
    root.config = {
      ...(root.config as Record<string, unknown>),
      apiKey: "legacy-secret",
    };

    const result = parsePromptBundleText(JSON.stringify(root));
    expect(isPromptBundleError(result)).toBe(false);
    if (isPromptBundleError(result)) return;

    expect(result.config).not.toHaveProperty("apiKey");
    expect(result.warnings.join(" ")).toContain("ignored for security");
  });
});
