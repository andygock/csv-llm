import type {
  EndpointType,
  InferenceConfig,
  ModelInfo,
  RowResult,
} from "../types";

const withNoTrailingSlash = (value: string) => value.replace(/\/+$/, "");

const makeHeaders = (apiKey: string) => {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (apiKey.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }

  return headers;
};

const createTimeoutSignal = (timeoutMs: number) => {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  return {
    signal: controller.signal,
    dispose: () => window.clearTimeout(timeoutId),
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

export const extractFromResponsesApi = (
  payload: Record<string, unknown>,
): RowResult => {
  const responseTextParts: string[] = [];
  const thinkingTextParts: string[] = [];

  if (typeof payload.output_text === "string") {
    responseTextParts.push(payload.output_text);
  }

  const outputItems = Array.isArray(payload.output) ? payload.output : [];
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

  if (payload.reasoning && typeof payload.reasoning === "object") {
    thinkingTextParts.push(...readTextSegments(payload.reasoning));
  }

  return {
    responseText: dedupeJoin(responseTextParts),
    thinkingText: dedupeJoin(thinkingTextParts),
    raw: payload,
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
): Record<string, unknown> => {
  if (config.endpoint === "responses") {
    const input: Array<Record<string, unknown>> = [];

    if (systemPrompt.trim()) {
      input.push({
        role: "system",
        content: [{ type: "input_text", text: systemPrompt }],
      });
    }

    input.push({
      role: "user",
      content: [{ type: "input_text", text: prompt }],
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

    messages.push({ role: "user", content: prompt });

    return {
      model: config.model,
      messages,
      temperature: config.temperature,
      max_tokens: config.maxOutputTokens,
    };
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
): Promise<ModelInfo[]> => {
  const { signal, dispose } = createTimeoutSignal(timeoutMs);

  try {
    const response = await fetch(`${withNoTrailingSlash(baseUrl)}/v1/models`, {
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
): Promise<RowResult> => {
  const { signal, dispose } = createTimeoutSignal(config.timeoutMs);
  const url = `${withNoTrailingSlash(config.baseUrl)}/v1/${config.endpoint}`;

  try {
    const bodyObj = buildRequestBody(config, systemPrompt, prompt);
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
      throw new Error(
        `Inference request failed (${response.status}): ${detail || response.statusText}`,
      );
    }
    const result = extractResult(config.endpoint, payload);

    const bytesOut =
      typeof TextEncoder !== "undefined"
        ? new TextEncoder().encode(rawText || "").length
        : (rawText || "").length;

    const extractTokenUsageFromPayload = (p: Record<string, unknown>) => {
      const usageCandidate = (() => {
        if (p.usage && typeof p.usage === "object" && p.usage !== null) {
          return p.usage as Record<string, unknown>;
        }
        if (
          p.token_usage &&
          typeof p.token_usage === "object" &&
          p.token_usage !== null
        ) {
          return p.token_usage as Record<string, unknown>;
        }
        if (
          p.meta &&
          typeof p.meta === "object" &&
          p.meta !== null &&
          (p.meta as Record<string, unknown>).usage &&
          typeof (p.meta as Record<string, unknown>).usage === "object"
        ) {
          return (p.meta as Record<string, unknown>).usage as Record<
            string,
            unknown
          >;
        }
        if (
          p.meta &&
          typeof p.meta === "object" &&
          p.meta !== null &&
          (p.meta as Record<string, unknown>).token_usage &&
          typeof (p.meta as Record<string, unknown>).token_usage === "object"
        ) {
          return (p.meta as Record<string, unknown>).token_usage as Record<
            string,
            unknown
          >;
        }
        return undefined;
      })();

      if (!usageCandidate) return undefined;

      const getNum = (keys: Array<string>) => {
        for (const k of keys) {
          const value = usageCandidate[k];
          if (typeof value === "number") return value;
        }
        return undefined;
      };

      const prompt_tokens = getNum([
        "prompt_tokens",
        "promptTokens",
        "prompt_token_count",
        "prompt_token",
      ]);
      const completion_tokens = getNum([
        "completion_tokens",
        "completionTokens",
        "completion_token_count",
        "completion_token",
      ]);
      const total_tokens = getNum([
        "total_tokens",
        "totalTokens",
        "total_token_count",
        "total_token",
      ]);

      return {
        prompt_tokens,
        completion_tokens,
        total_tokens,
      };
    };

    const tokens = extractTokenUsageFromPayload(payload);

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

// Streaming helper: perform a POST that returns `text/event-stream` and parse
// SSE "data: JSON" frames. Calls `onDelta` for incremental text deltas and
// `onComplete` when finished. Accepts an optional external AbortSignal.
export const streamInfer = async (
  config: InferenceConfig,
  systemPrompt: string,
  prompt: string,
  onDelta: (delta: string, full: string, raw?: Record<string, unknown>) => void,
  onComplete: (full: string, raw?: Record<string, unknown>) => void,
  onError?: (err: Error) => void,
  externalSignal?: AbortSignal,
): Promise<void> => {
  const url = `${withNoTrailingSlash(config.baseUrl)}/v1/${config.endpoint}`;

  const controller = new AbortController();
  const timeoutId = window.setTimeout(
    () => controller.abort(),
    config.timeoutMs,
  );
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener("abort", () => controller.abort());
  }

  try {
    const body = JSON.stringify({
      ...buildRequestBody(config, systemPrompt, prompt),
      stream: true,
    });
    const response = await fetch(url, {
      method: "POST",
      headers: makeHeaders(config.apiKey),
      body,
      signal: controller.signal,
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(
        `Streaming request failed (${response.status}): ${text || response.statusText}`,
      );
    }

    if (!response.body) {
      throw new Error("Streaming response has no body");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let lastFull = "";
    let accumulated = "";

    const flushLine = (line: string) => {
      if (!line.startsWith("data:")) return;
      const payload = line.slice(5).trim();
      if (!payload) return;
      if (payload === "[DONE]") {
        onComplete(accumulated, undefined);
        return;
      }

      try {
        const parsed = JSON.parse(payload) as Record<string, unknown>;
        const parts = readTextSegments(parsed);
        const full = parts.join("");
        if (!full) return;
        let delta = full;
        if (lastFull && full.startsWith(lastFull)) {
          delta = full.slice(lastFull.length);
        }
        lastFull = full;
        accumulated = full;
        onDelta(delta, accumulated, parsed);
      } catch (err) {
        // ignore non-json frames
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split(/\r?\n/);
      buffer = parts.pop() ?? "";
      for (const line of parts) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        if (trimmed.startsWith("data:")) flushLine(trimmed);
      }
    }

    if (buffer.trim()) {
      buffer.split(/\r?\n/).forEach((ln) => flushLine(ln.trim()));
    }

    onComplete(accumulated, undefined);
  } catch (err) {
    if (onError && err instanceof Error) onError(err);
    else if (err instanceof Error) throw err;
  } finally {
    window.clearTimeout(timeoutId);
  }
};
