import type {
  EndpointType,
  InferenceConfig,
  InferenceImage,
  ModelInfo,
  RowResult,
} from "../types";

const withNoTrailingSlash = (value: string) => value.replace(/\/+$/, "");

// Accept either a server root or an OpenAI-compatible base URL ending in /v1.
const withApiVersion = (baseUrl: string) => {
  const normalizedBaseUrl = withNoTrailingSlash(baseUrl);
  return /\/v1$/i.test(normalizedBaseUrl)
    ? normalizedBaseUrl
    : `${normalizedBaseUrl}/v1`;
};

const makeHeaders = (apiKey: string) => {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (apiKey.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }

  return headers;
};

export class InferenceHttpError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "InferenceHttpError";
    this.status = status;
  }
}

/** Retry transient transport failures, but not invalid credentials or payloads. */
export const isRetryableInferenceError = (error: unknown) =>
  !(error instanceof InferenceHttpError) ||
  error.status === 408 ||
  error.status === 409 ||
  error.status === 425 ||
  error.status === 429 ||
  error.status >= 500;

const createRequestSignal = (
  timeoutMs: number,
  externalSignal?: AbortSignal,
) => {
  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  const abortFromExternalSignal = () => controller.abort();

  if (externalSignal?.aborted) {
    controller.abort();
  } else {
    externalSignal?.addEventListener("abort", abortFromExternalSignal, {
      once: true,
    });
  }

  return {
    signal: controller.signal,
    dispose: () => {
      globalThis.clearTimeout(timeoutId);
      externalSignal?.removeEventListener("abort", abortFromExternalSignal);
    },
  };
};

const readTextSegments = (value: unknown): string[] => {
  if (typeof value === "string") {
    return [value];
  }

  if (Array.isArray(value)) {
    return value.flatMap((item) => readTextSegments(item));
  }

  if (!value || typeof value !== "object") {
    return [];
  }

  const record = value as Record<string, unknown>;
  const output: string[] = [];

  if (typeof record.text === "string") {
    output.push(record.text);
  }

  // Responses API streaming events often use `delta` for incremental text.
  if (typeof record.delta === "string") {
    output.push(record.delta);
  }

  if (typeof record.content === "string") {
    output.push(record.content);
  }

  if (typeof record.summary === "string") {
    output.push(record.summary);
  }

  if (Array.isArray(record.content)) {
    output.push(...record.content.flatMap((item) => readTextSegments(item)));
  }

  return output;
};

const dedupeJoin = (parts: string[]) =>
  Array.from(new Set(parts.map((part) => part.trim()).filter(Boolean))).join(
    "\n\n",
  );

type NormalizedTokenUsage = {
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
  cached_tokens?: number;
  reasoning_tokens?: number;
  prompt_tokens?: number;
  completion_tokens?: number;
};

const getUsageRecord = (payload: Record<string, unknown>) => {
  if (payload.usage && typeof payload.usage === "object" && payload.usage) {
    return payload.usage as Record<string, unknown>;
  }

  if (
    payload.token_usage &&
    typeof payload.token_usage === "object" &&
    payload.token_usage
  ) {
    return payload.token_usage as Record<string, unknown>;
  }

  if (payload.meta && typeof payload.meta === "object" && payload.meta) {
    const meta = payload.meta as Record<string, unknown>;
    if (meta.usage && typeof meta.usage === "object" && meta.usage) {
      return meta.usage as Record<string, unknown>;
    }
    if (
      meta.token_usage &&
      typeof meta.token_usage === "object" &&
      meta.token_usage
    ) {
      return meta.token_usage as Record<string, unknown>;
    }
  }

  return undefined;
};

const unwrapResponsesPayload = (payload: Record<string, unknown>) => {
  if (
    payload.type === "response.completed" &&
    payload.response &&
    typeof payload.response === "object"
  ) {
    return payload.response as Record<string, unknown>;
  }

  if (
    payload.type === "response.done" &&
    payload.response &&
    typeof payload.response === "object"
  ) {
    return payload.response as Record<string, unknown>;
  }

  return payload;
};

const getNestedNumber = (record: Record<string, unknown>, path: string[]) => {
  let current: unknown = record;

  for (const key of path) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[key];
  }

  return typeof current === "number" ? current : undefined;
};

const extractTokenUsage = (
  payload: Record<string, unknown>,
): NormalizedTokenUsage | undefined => {
  const usageCandidate = getUsageRecord(payload);
  if (!usageCandidate) return undefined;

  const getNum = (keys: string[]) => {
    for (const key of keys) {
      const value = usageCandidate[key];
      if (typeof value === "number") return value;
    }
    return undefined;
  };

  const inputTokens =
    getNum(["input_tokens", "prompt_tokens", "promptTokens"]) ?? undefined;
  const outputTokens =
    getNum(["output_tokens", "completion_tokens", "completionTokens"]) ??
    undefined;
  const totalTokens =
    getNum(["total_tokens", "totalTokens", "total_token_count"]) ?? undefined;
  const cachedTokens =
    getNum(["cached_tokens", "cachedTokens"]) ??
    getNestedNumber(usageCandidate, [
      "input_tokens_details",
      "cached_tokens",
    ]) ??
    getNestedNumber(usageCandidate, ["input_tokens_details", "cachedTokens"]);
  const reasoningTokens =
    getNum(["reasoning_tokens", "reasoningTokens"]) ??
    getNestedNumber(usageCandidate, [
      "output_tokens_details",
      "reasoning_tokens",
    ]) ??
    getNestedNumber(usageCandidate, [
      "output_tokens_details",
      "reasoningTokens",
    ]) ??
    getNestedNumber(usageCandidate, [
      "completion_tokens_details",
      "reasoning_tokens",
    ]) ??
    getNestedNumber(usageCandidate, [
      "completion_tokens_details",
      "reasoningTokens",
    ]);

  if (
    inputTokens == null &&
    outputTokens == null &&
    totalTokens == null &&
    cachedTokens == null &&
    reasoningTokens == null
  ) {
    return undefined;
  }

  // Preserve both API families: Responses API uses input/output tokens, while
  // chat-completions-style payloads typically use prompt/completion tokens.
  return {
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    total_tokens: totalTokens,
    cached_tokens: cachedTokens,
    reasoning_tokens: reasoningTokens,
    prompt_tokens: inputTokens,
    completion_tokens: outputTokens,
  };
};

export const extractFromResponsesApi = (
  payload: Record<string, unknown>,
): RowResult => {
  const responsePayload = unwrapResponsesPayload(payload);
  const responseTextParts: string[] = [];
  const thinkingTextParts: string[] = [];

  if (typeof responsePayload.output_text === "string") {
    responseTextParts.push(responsePayload.output_text);
  }

  const outputItems = Array.isArray(responsePayload.output)
    ? responsePayload.output
    : [];
  for (const item of outputItems) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const itemType = typeof record.type === "string" ? record.type : "";
    const contentItems = Array.isArray(record.content) ? record.content : [];

    if (itemType.includes("reasoning") || itemType.includes("thinking")) {
      thinkingTextParts.push(...readTextSegments(record));
      continue;
    }

    for (const content of contentItems) {
      if (!content || typeof content !== "object") continue;
      const contentRecord = content as Record<string, unknown>;
      const contentType =
        typeof contentRecord.type === "string" ? contentRecord.type : "";

      if (
        contentType.includes("reasoning") ||
        contentType.includes("thinking")
      ) {
        thinkingTextParts.push(...readTextSegments(contentRecord));
      } else {
        responseTextParts.push(...readTextSegments(contentRecord));
      }
    }

    if (contentItems.length === 0) {
      responseTextParts.push(...readTextSegments(record));
    }
  }

  if (
    responsePayload.reasoning &&
    typeof responsePayload.reasoning === "object"
  ) {
    thinkingTextParts.push(...readTextSegments(responsePayload.reasoning));
  }

  return {
    responseText: dedupeJoin(responseTextParts),
    thinkingText: dedupeJoin(thinkingTextParts),
    raw: responsePayload,
    tokens: extractTokenUsage(responsePayload),
  };
};

const extractFromChatCompletions = (
  payload: Record<string, unknown>,
): RowResult => {
  const choices = Array.isArray(payload.choices) ? payload.choices : [];
  const firstChoice = choices[0] as Record<string, unknown> | undefined;
  const message = firstChoice?.message as Record<string, unknown> | undefined;
  const responseTextParts: string[] = [];
  const thinkingTextParts: string[] = [];

  if (message?.content) {
    responseTextParts.push(...readTextSegments(message.content));
  }

  ["reasoning", "reasoning_content", "thinking", "analysis"].forEach((key) => {
    if (message && key in message) {
      thinkingTextParts.push(...readTextSegments(message[key]));
    }
  });

  if (firstChoice?.text) {
    responseTextParts.push(...readTextSegments(firstChoice.text));
  }

  return {
    responseText: dedupeJoin(responseTextParts),
    thinkingText: dedupeJoin(thinkingTextParts),
    raw: payload,
    tokens: extractTokenUsage(payload),
  };
};

const extractFromCompletions = (
  payload: Record<string, unknown>,
): RowResult => {
  const choices = Array.isArray(payload.choices) ? payload.choices : [];
  const firstChoice = choices[0] as Record<string, unknown> | undefined;

  return {
    responseText: dedupeJoin(
      readTextSegments(firstChoice?.text ?? payload.text ?? ""),
    ),
    thinkingText: "",
    raw: payload,
    tokens: extractTokenUsage(payload),
  };
};

const extractResult = (
  endpoint: EndpointType,
  payload: Record<string, unknown>,
) => {
  if (endpoint === "responses") {
    return extractFromResponsesApi(payload);
  }

  if (endpoint === "chat/completions") {
    return extractFromChatCompletions(payload);
  }

  return extractFromCompletions(payload);
};

const buildRequestBody = (
  config: InferenceConfig,
  systemPrompt: string,
  prompt: string,
  image?: InferenceImage,
): Record<string, unknown> => {
  if (config.endpoint === "responses") {
    const input: Array<Record<string, unknown>> = [];

    if (systemPrompt.trim()) {
      input.push({
        role: "system",
        content: [{ type: "input_text", text: systemPrompt }],
      });
    }

    const userContent: Array<Record<string, unknown>> = [
      { type: "input_text", text: prompt },
    ];
    if (image) {
      userContent.push({ type: "input_image", image_url: image.dataUrl });
    }

    input.push({
      role: "user",
      content: userContent,
    });

    return {
      model: config.model,
      input,
      temperature: config.temperature,
      max_output_tokens: config.maxOutputTokens,
      reasoning: {
        effort: config.reasoningEffort,
      },
    };
  }

  if (config.endpoint === "chat/completions") {
    const messages: Array<Record<string, unknown>> = [];

    if (systemPrompt.trim()) {
      messages.push({ role: "system", content: systemPrompt });
    }

    messages.push({
      role: "user",
      content: image
        ? [
            { type: "text", text: prompt },
            { type: "image_url", image_url: { url: image.dataUrl } },
          ]
        : prompt,
    });

    return {
      model: config.model,
      messages,
      temperature: config.temperature,
      max_tokens: config.maxOutputTokens,
    };
  }

  if (image) {
    throw new Error(
      "The legacy Completions endpoint cannot accept images. Choose Responses or Chat Completions.",
    );
  }

  return {
    model: config.model,
    prompt: [
      systemPrompt.trim() ? `System:\n${systemPrompt}` : "",
      `User:\n${prompt}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
    temperature: config.temperature,
    max_tokens: config.maxOutputTokens,
  };
};

export const fetchModels = async (
  baseUrl: string,
  apiKey: string,
  timeoutMs: number,
  externalSignal?: AbortSignal,
): Promise<ModelInfo[]> => {
  const { signal, dispose } = createRequestSignal(timeoutMs, externalSignal);

  try {
    const response = await fetch(`${withApiVersion(baseUrl)}/models`, {
      method: "GET",
      headers: makeHeaders(apiKey),
      signal,
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(
        `Model list request failed (${response.status}): ${body || response.statusText}`,
      );
    }

    const json = (await response.json()) as { data?: ModelInfo[] };
    return Array.isArray(json.data) ? json.data : [];
  } finally {
    dispose();
  }
};

export const inferSingleRow = async (
  config: InferenceConfig,
  systemPrompt: string,
  prompt: string,
  externalSignal?: AbortSignal,
  image?: InferenceImage,
): Promise<RowResult> => {
  const { signal, dispose } = createRequestSignal(
    config.timeoutMs,
    externalSignal,
  );
  const url = `${withApiVersion(config.baseUrl)}/${config.endpoint}`;

  try {
    const bodyObj = buildRequestBody(config, systemPrompt, prompt, image);
    const bodyStr = JSON.stringify(bodyObj);
    const bytesIn =
      typeof TextEncoder !== "undefined"
        ? new TextEncoder().encode(bodyStr).length
        : bodyStr.length;

    const response = await fetch(url, {
      method: "POST",
      headers: makeHeaders(config.apiKey),
      body: bodyStr,
      signal,
    });

    const rawText = await response.text();
    let payload: Record<string, unknown> = {};

    try {
      payload = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      throw new Error(
        `Inference response was not valid JSON. Raw response: ${rawText.slice(0, 4000)}`,
      );
    }

    if (!response.ok) {
      const detail =
        typeof payload.error === "object"
          ? JSON.stringify(payload.error)
          : rawText;
      throw new InferenceHttpError(
        `Inference request failed (${response.status}): ${detail || response.statusText}`,
        response.status,
      );
    }
    const result = extractResult(config.endpoint, payload);

    const bytesOut =
      typeof TextEncoder !== "undefined"
        ? new TextEncoder().encode(rawText || "").length
        : (rawText || "").length;
    const tokens = extractTokenUsage(payload);

    if (!result.responseText.trim()) {
      throw new Error(
        "Inference completed but no response text could be extracted from the payload.",
      );
    }

    return {
      ...result,
      tokens,
      bytesIn,
      bytesOut,
    };
  } finally {
    dispose();
  }
};

// Perform a Responses API streaming request and accumulate delta events into a
// complete RowResult. The callback is intentionally limited to live display;
// callers should persist only the returned, validated final result.
export const streamInfer = async (
  config: InferenceConfig,
  systemPrompt: string,
  prompt: string,
  onDelta: (delta: string, full: string, raw?: Record<string, unknown>) => void,
  externalSignal?: AbortSignal,
  image?: InferenceImage,
): Promise<RowResult> => {
  const url = `${withApiVersion(config.baseUrl)}/${config.endpoint}`;
  const { signal, dispose } = createRequestSignal(
    config.timeoutMs,
    externalSignal,
  );

  try {
    const body = JSON.stringify({
      ...buildRequestBody(config, systemPrompt, prompt, image),
      stream: true,
    });
    const bytesIn = new TextEncoder().encode(body).length;
    const response = await fetch(url, {
      method: "POST",
      headers: makeHeaders(config.apiKey),
      body,
      signal,
    });

    if (!response.ok) {
      const text = await response.text();
      throw new InferenceHttpError(
        `Streaming request failed (${response.status}): ${text || response.statusText}`,
        response.status,
      );
    }

    if (!response.body) {
      throw new Error("Streaming response has no body");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let accumulated = "";
    let bytesOut = 0;
    let lastCompletedPayload: Record<string, unknown> | undefined;

    const flushLine = (line: string) => {
      if (!line.startsWith("data:")) return;
      const payload = line.slice(5).trim();
      if (!payload) return;
      if (payload === "[DONE]") return;

      try {
        const parsed = JSON.parse(payload) as Record<string, unknown>;
        if (
          parsed.type === "response.completed" ||
          parsed.type === "response.done"
        ) {
          lastCompletedPayload = unwrapResponsesPayload(parsed);
          return;
        }

        // Official Responses API delta events contain only the new fragment.
        // Some compatible servers omit the event type but still return delta.
        const eventType = typeof parsed.type === "string" ? parsed.type : "";
        const isOutputTextEvent = eventType === "response.output_text.delta";
        const isUntypedCompatibilityEvent = !eventType;
        let delta = "";
        if (isOutputTextEvent || isUntypedCompatibilityEvent) {
          delta =
            typeof parsed.delta === "string"
              ? parsed.delta
              : typeof parsed.output_text === "string"
                ? parsed.output_text
                : "";
        }
        if (!delta) return;

        if (typeof parsed.output_text === "string") {
          accumulated = delta;
        } else {
          accumulated += delta;
        }
        onDelta(delta, accumulated, parsed);
      } catch {
        // Ignore comments and non-JSON compatibility frames.
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytesOut += value.byteLength;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split(/\r?\n/);
      buffer = parts.pop() ?? "";
      for (const line of parts) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        if (trimmed.startsWith("data:")) flushLine(trimmed);
      }
    }

    buffer += decoder.decode();

    if (buffer.trim()) {
      buffer.split(/\r?\n/).forEach((ln) => flushLine(ln.trim()));
    }

    const completedResult = lastCompletedPayload
      ? extractFromResponsesApi(lastCompletedPayload)
      : undefined;
    const responseText = completedResult?.responseText || accumulated;

    if (!responseText.trim()) {
      throw new Error(
        "Streaming completed but no response text could be extracted.",
      );
    }

    return {
      responseText,
      thinkingText: completedResult?.thinkingText ?? "",
      raw: completedResult?.raw ?? lastCompletedPayload ?? {},
      tokens: completedResult?.tokens,
      bytesIn,
      bytesOut,
    };
  } finally {
    dispose();
  }
};
