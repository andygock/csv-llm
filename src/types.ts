export type EndpointType = "responses" | "chat/completions" | "completions";

export type CsvRow = Record<string, string>;

// Image bytes stay outside CsvRow so previews and exports cannot accidentally
// serialize large data URLs. The array position associates an image with a row.
export type ImageAsset = {
  fileName: string;
  mimeType: string;
  dataUrl: string;
  thumbnailUrl: string;
};

export type InferenceImage = Pick<
  ImageAsset,
  "fileName" | "mimeType" | "dataUrl"
>;

export type PromptPreset = {
  id: string;
  label: string;
  value: string;
  columnHeadingSelectors?: string[];
};

export type PromptSessionBundle = {
  schema: "csv-llm/inference-session";
  schemaVersion: number;
  app: {
    name: string;
    version: string;
  };
  createdAt: string;
  // API credentials are deliberately excluded from portable session files.
  config: SavedInferenceConfig;
  systemPrompt: string;
  promptTemplate: string;
  systemPresetId: string;
  formatterPresetId: string;
  selectedColumns: string[];
};

export type PromptSessionImportResult = {
  config?: SavedInferenceConfig;
  systemPrompt: string;
  promptTemplate: string;
  systemPresetId?: string;
  formatterPresetId?: string;
  selectedColumns?: string[];
  schemaVersion: number;
  warnings: string[];
};

export type PromptSessionImportError = {
  title: string;
  details: string[];
};

export type FormatterPreset = {
  id: string;
  label: string;
  description: string;
  template: string;
};

export type LogLevel = "info" | "success" | "warn" | "error";

export type ProcessLog = {
  id: string;
  at: string;
  level: LogLevel;
  message: string;
};

export type RowResult = {
  responseText: string;
  thinkingText: string;
  raw: unknown;
  // Optional token/byte usage extracted from the inference response
  tokens?: {
    // OpenAI Responses API / LM Studio Responses API terminology
    input_tokens?: number;
    output_tokens?: number;
    cached_tokens?: number;
    reasoning_tokens?: number;
    // Legacy chat-completions terminology kept for backwards compatibility
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  bytesIn?: number;
  bytesOut?: number;
  // If tokens were estimated client-side, mark source
  tokensSource?: "api" | "fallback";
  // Duration of inference in milliseconds (measured client-side)
  durationMs?: number;
};

export type ProcessingState =
  | "idle"
  | "running"
  | "paused"
  | "cancelled"
  | "completed"
  | "error";

export type ModelInfo = {
  id: string;
  object?: string;
  owned_by?: string;
};

export type InferenceConfig = {
  baseUrl: string;
  apiKey: string;
  endpoint: EndpointType;
  model: string;
  timeoutMs: number;
  temperature: number;
  maxOutputTokens: number;
  reasoningEffort:
    | "off"
    | "none"
    | "minimal"
    | "on"
    | "low"
    | "medium"
    | "high"
    | "xhigh";
  maxRetries: number;
  stopOnError: boolean;
  limitRows: boolean;
  rowLimit: number;
};

export type SavedInferenceConfig = Omit<InferenceConfig, "apiKey">;

export type ProcessingStats = {
  processed: number;
  success: number;
  failed: number;
  total: number;
  currentRowIndex: number | null;
};

export type ProcessingTokenStats = {
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  totalCachedTokens: number;
  totalBytesIn: number;
  totalBytesOut: number;
  perRowTokens: number[];
  tokensAvailable: boolean;
  // Timing stats
  totalDurationMs?: number;
  perRowDurations?: number[];
};

export type CurrentActivity = {
  rowIndex: number | null;
  prompt: string;
  thinking: string;
  response: string;
  error: string;
};
