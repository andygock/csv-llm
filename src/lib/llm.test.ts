import { afterEach, describe, expect, it, vi } from "vitest";
import type { InferenceConfig } from "../types";
import {
  fetchModels,
  inferSingleRow,
  InferenceHttpError,
  isRetryableInferenceError,
  streamInfer,
} from "./llm";

const config: InferenceConfig = {
  baseUrl: "http://127.0.0.1:1234/v1",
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

describe("OpenAI-compatible base URLs", () => {
  it("uses a nested provider API prefix without rewriting it", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ data: [] }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await fetchModels("https://api.deepinfra.com/v1/openai/", "", 10_000);

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.deepinfra.com/v1/openai/models",
      expect.any(Object),
    );
  });

  it("does not add an implicit API version to a server root", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ data: [] }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await fetchModels("https://api.example.com", "", 10_000);

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.example.com/models",
      expect.any(Object),
    );
  });
});

describe("retry classification", () => {
  it("retries transient statuses but not invalid credentials", () => {
    expect(isRetryableInferenceError(new InferenceHttpError("busy", 429))).toBe(
      true,
    );
    expect(
      isRetryableInferenceError(new InferenceHttpError("unauthorized", 401)),
    ).toBe(false);
  });
});

describe("Responses API streaming", () => {
  it("accumulates independent output_text delta events", async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'data: {"type":"response.output_text.delta","delta":"Hel"}\n\n',
          ),
        );
        controller.enqueue(
          encoder.encode(
            'data: {"type":"response.output_text.delta","delta":"lo"}\n\n',
          ),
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

  it("does not mix reasoning deltas into response text", async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'data: {"type":"response.reasoning_summary_text.delta","delta":"private reasoning"}\n\n',
          ),
        );
        controller.enqueue(
          encoder.encode(
            'data: {"type":"response.output_text.delta","delta":"answer"}\n\n',
          ),
        );
        controller.close();
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(stream, { status: 200 })),
    );

    const result = await streamInfer(config, "system", "prompt", () => {});

    expect(result.responseText).toBe("answer");
  });
});

describe("multimodal requests", () => {
  const image = {
    fileName: "example.png",
    mimeType: "image/png",
    dataUrl: "data:image/png;base64,aW1hZ2U=",
  };

  it("adds an input_image part to Responses API requests", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ output_text: "described" }), {
        status: 200,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await inferSingleRow(config, "system", "describe", undefined, image);

    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const body = JSON.parse(String(request.body)) as {
      input: Array<{ role: string; content: Array<Record<string, unknown>> }>;
    };
    expect(body.input[1]?.content).toEqual([
      { type: "input_text", text: "describe" },
      { type: "input_image", image_url: image.dataUrl },
    ]);
  });

  it("adds an image_url part to Chat Completions requests", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ choices: [{ message: { content: "described" } }] }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    await inferSingleRow(
      { ...config, endpoint: "chat/completions" },
      "system",
      "describe",
      undefined,
      image,
    );

    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const body = JSON.parse(String(request.body)) as {
      messages: Array<{ role: string; content: unknown }>;
    };
    expect(body.messages[1]?.content).toEqual([
      { type: "text", text: "describe" },
      { type: "image_url", image_url: { url: image.dataUrl } },
    ]);
  });

  it("rejects images for the legacy Completions endpoint", async () => {
    await expect(
      inferSingleRow(
        { ...config, endpoint: "completions" },
        "system",
        "describe",
        undefined,
        image,
      ),
    ).rejects.toThrow("legacy Completions endpoint cannot accept images");
  });
});
