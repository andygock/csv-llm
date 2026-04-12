import type { EndpointType, InferenceConfig, ModelInfo, RowResult } from '../types';

const withNoTrailingSlash = (value: string) => value.replace(/\/+$/, '');

const makeHeaders = (apiKey: string) => {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (apiKey.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }

  return headers;
};

const createTimeoutSignal = (timeoutMs: number) => {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  return { signal: controller.signal, dispose: () => window.clearTimeout(timeoutId) };
};

const readTextSegments = (value: unknown): string[] => {
  if (typeof value === 'string') {
    return [value];
  }

  if (Array.isArray(value)) {
    return value.flatMap((item) => readTextSegments(item));
  }

  if (!value || typeof value !== 'object') {
    return [];
  }

  const record = value as Record<string, unknown>;
  const output: string[] = [];

  if (typeof record.text === 'string') {
    output.push(record.text);
  }

  if (typeof record.content === 'string') {
    output.push(record.content);
  }

  if (typeof record.summary === 'string') {
    output.push(record.summary);
  }

  if (Array.isArray(record.content)) {
    output.push(...record.content.flatMap((item) => readTextSegments(item)));
  }

  return output;
};

const dedupeJoin = (parts: string[]) => Array.from(new Set(parts.map((part) => part.trim()).filter(Boolean))).join('\n\n');

const extractFromResponsesApi = (payload: Record<string, unknown>): RowResult => {
  const responseTextParts: string[] = [];
  const thinkingTextParts: string[] = [];

  if (typeof payload.output_text === 'string') {
    responseTextParts.push(payload.output_text);
  }

  const outputItems = Array.isArray(payload.output) ? payload.output : [];
  for (const item of outputItems) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const itemType = typeof record.type === 'string' ? record.type : '';
    const contentItems = Array.isArray(record.content) ? record.content : [];

    if (itemType.includes('reasoning') || itemType.includes('thinking')) {
      thinkingTextParts.push(...readTextSegments(record));
      continue;
    }

    for (const content of contentItems) {
      if (!content || typeof content !== 'object') continue;
      const contentRecord = content as Record<string, unknown>;
      const contentType = typeof contentRecord.type === 'string' ? contentRecord.type : '';

      if (contentType.includes('reasoning') || contentType.includes('thinking')) {
        thinkingTextParts.push(...readTextSegments(contentRecord));
      } else {
        responseTextParts.push(...readTextSegments(contentRecord));
      }
    }

    if (contentItems.length === 0) {
      responseTextParts.push(...readTextSegments(record));
    }
  }

  if (payload.reasoning && typeof payload.reasoning === 'object') {
    thinkingTextParts.push(...readTextSegments(payload.reasoning));
  }

  return {
    responseText: dedupeJoin(responseTextParts),
    thinkingText: dedupeJoin(thinkingTextParts),
    raw: payload,
  };
};

const extractFromChatCompletions = (payload: Record<string, unknown>): RowResult => {
  const choices = Array.isArray(payload.choices) ? payload.choices : [];
  const firstChoice = choices[0] as Record<string, unknown> | undefined;
  const message = firstChoice?.message as Record<string, unknown> | undefined;
  const responseTextParts: string[] = [];
  const thinkingTextParts: string[] = [];

  if (message?.content) {
    responseTextParts.push(...readTextSegments(message.content));
  }

  ['reasoning', 'reasoning_content', 'thinking', 'analysis'].forEach((key) => {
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

const extractFromCompletions = (payload: Record<string, unknown>): RowResult => {
  const choices = Array.isArray(payload.choices) ? payload.choices : [];
  const firstChoice = choices[0] as Record<string, unknown> | undefined;

  return {
    responseText: dedupeJoin(readTextSegments(firstChoice?.text ?? payload.text ?? '')),
    thinkingText: '',
    raw: payload,
  };
};

const extractResult = (endpoint: EndpointType, payload: Record<string, unknown>) => {
  if (endpoint === 'responses') {
    return extractFromResponsesApi(payload);
  }

  if (endpoint === 'chat/completions') {
    return extractFromChatCompletions(payload);
  }

  return extractFromCompletions(payload);
};

const buildRequestBody = (
  config: InferenceConfig,
  systemPrompt: string,
  prompt: string,
): Record<string, unknown> => {
  if (config.endpoint === 'responses') {
    const input: Array<Record<string, unknown>> = [];

    if (systemPrompt.trim()) {
      input.push({
        role: 'system',
        content: [{ type: 'input_text', text: systemPrompt }],
      });
    }

    input.push({
      role: 'user',
      content: [{ type: 'input_text', text: prompt }],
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

  if (config.endpoint === 'chat/completions') {
    const messages: Array<Record<string, unknown>> = [];

    if (systemPrompt.trim()) {
      messages.push({ role: 'system', content: systemPrompt });
    }

    messages.push({ role: 'user', content: prompt });

    return {
      model: config.model,
      messages,
      temperature: config.temperature,
      max_tokens: config.maxOutputTokens,
    };
  }

  return {
    model: config.model,
    prompt: [systemPrompt.trim() ? `System:\n${systemPrompt}` : '', `User:\n${prompt}`].filter(Boolean).join('\n\n'),
    temperature: config.temperature,
    max_tokens: config.maxOutputTokens,
  };
};

export const fetchModels = async (baseUrl: string, apiKey: string, timeoutMs: number): Promise<ModelInfo[]> => {
  const { signal, dispose } = createTimeoutSignal(timeoutMs);

  try {
    const response = await fetch(`${withNoTrailingSlash(baseUrl)}/v1/models`, {
      method: 'GET',
      headers: makeHeaders(apiKey),
      signal,
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Model list request failed (${response.status}): ${body || response.statusText}`);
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
    const response = await fetch(url, {
      method: 'POST',
      headers: makeHeaders(config.apiKey),
      body: JSON.stringify(buildRequestBody(config, systemPrompt, prompt)),
      signal,
    });

    const rawText = await response.text();
    let payload: Record<string, unknown> = {};

    try {
      payload = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      throw new Error(`Inference response was not valid JSON. Raw response: ${rawText.slice(0, 4000)}`);
    }

    if (!response.ok) {
      const detail = typeof payload.error === 'object' ? JSON.stringify(payload.error) : rawText;
      throw new Error(`Inference request failed (${response.status}): ${detail || response.statusText}`);
    }

    const result = extractResult(config.endpoint, payload);

    if (!result.responseText.trim()) {
      throw new Error('Inference completed but no response text could be extracted from the payload.');
    }

    return result;
  } finally {
    dispose();
  }
};
