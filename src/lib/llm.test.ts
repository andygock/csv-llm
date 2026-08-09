import { afterEach, describe, expect, it, vi } from "vitest";
import type { InferenceConfig } from "../types";
import { streamInfer } from "./llm";

const config: InferenceConfig = {
  baseUrl: "http://127.0.0.1:1234",
  apiKey: "",
  endpoint: "responses",
  model: "test-model",
  timeoutMs: 10_000,
  temperature: 0.2,
  maxOutputTokens: 100,
  reasoningEffort: "medium",
  maxRetries: 0,
  stopOnError: false,
  limitRows: false,
  rowLimit: 10,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Responses API streaming", () => {
  it("accumulates independent output_text delta events", async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('data: {"type":"response.output_text.delta","delta":"Hel"}\n\n'),
        );
        controller.enqueue(
          encoder.encode('data: {"type":"response.output_text.delta","delta":"lo"}\n\n'),
        );
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(stream, { status: 200 })),
    );
    const liveValues: string[] = [];

    const result = await streamInfer(
      config,
      "system",
      "prompt",
      (_delta, full) => liveValues.push(full),
    );

    expect(liveValues).toEqual(["Hel", "Hello"]);
    expect(result.responseText).toBe("Hello");
    expect(result.bytesIn).toBeGreaterThan(0);
    expect(result.bytesOut).toBeGreaterThan(0);
  });
});
