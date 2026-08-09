import type { EndpointType, InferenceConfig } from "../types";

export const INFERENCE_LIMITS = {
  timeoutMs: { min: 1_000, max: 3_600_000 },
  temperature: { min: 0, max: 2 },
  maxOutputTokens: { min: 1, max: 1_000_000 },
  maxRetries: { min: 0, max: 10 },
  rowLimit: { min: 1, max: 1_000_000 },
} as const;

const ENDPOINTS: EndpointType[] = [
  "responses",
  "chat/completions",
  "completions",
];

const REASONING_EFFORTS: InferenceConfig["reasoningEffort"][] = [
  "off",
  "none",
  "minimal",
  "on",
  "low",
  "medium",
  "high",
  "xhigh",
];

export const isEndpointType = (value: unknown): value is EndpointType =>
  typeof value === "string" && ENDPOINTS.includes(value as EndpointType);

export const normalizeConfigNumber = (
  value: number,
  fallback: number,
  bounds: { min: number; max: number },
  integer = false,
) => {
  if (!Number.isFinite(value)) return fallback;
  const normalized = integer ? Math.round(value) : value;
  return Math.min(bounds.max, Math.max(bounds.min, normalized));
};

const isHttpUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

/** Validate state again at the execution boundary; input attributes are advisory. */
export const getInferenceConfigError = (config: InferenceConfig) => {
  if (!isHttpUrl(config.baseUrl.trim())) {
    return "Base URL must be an absolute HTTP or HTTPS URL.";
  }
  if (!isEndpointType(config.endpoint)) return "Inference endpoint is invalid.";
  if (!REASONING_EFFORTS.includes(config.reasoningEffort)) {
    return "Reasoning effort is invalid.";
  }

  const numericChecks: Array<{
    label: string;
    value: number;
    bounds: { min: number; max: number };
    integer?: boolean;
  }> = [
    {
      label: "Timeout",
      value: config.timeoutMs,
      bounds: INFERENCE_LIMITS.timeoutMs,
      integer: true,
    },
    {
      label: "Temperature",
      value: config.temperature,
      bounds: INFERENCE_LIMITS.temperature,
    },
    {
      label: "Max output tokens",
      value: config.maxOutputTokens,
      bounds: INFERENCE_LIMITS.maxOutputTokens,
      integer: true,
    },
    {
      label: "Retries",
      value: config.maxRetries,
      bounds: INFERENCE_LIMITS.maxRetries,
      integer: true,
    },
    {
      label: "Row limit",
      value: config.rowLimit,
      bounds: INFERENCE_LIMITS.rowLimit,
      integer: true,
    },
  ];

  for (const { label, value, bounds, integer } of numericChecks) {
    if (
      !Number.isFinite(value) ||
      (integer && !Number.isInteger(value)) ||
      value < bounds.min ||
      value > bounds.max
    ) {
      return `${label} must be ${integer ? "an integer " : ""}between ${bounds.min} and ${bounds.max}.`;
    }
  }

  return "";
};
