import packageJson from "../../package.json";
import type {
  InferenceConfig,
  PromptSessionBundle,
  PromptSessionImportError,
  PromptSessionImportResult,
} from "../types";

const PROMPT_BUNDLE_SCHEMA = "csv-llm/inference-session" as const;
const PROMPT_BUNDLE_SCHEMA_VERSION = 2;

type UnknownRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is UnknownRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isString = (value: unknown): value is string => typeof value === "string";

const isBoolean = (value: unknown): value is boolean =>
  typeof value === "boolean";

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(isString);

const coerceString = (value: unknown): string | null =>
  isString(value) ? value : null;

const buildDetailedError = (
  title: string,
  details: string[],
): PromptSessionImportError => ({
  title,
  details,
});

const isPromptBundleImportError = (
  value: UnknownRecord | PromptSessionImportError,
): value is PromptSessionImportError =>
  "title" in value && typeof value.title === "string" && Array.isArray(value.details);

const parseJsonSafely = (text: string): UnknownRecord | PromptSessionImportError => {
  const trimmed = text.replace(/^\uFEFF/, "").trim();
  if (!trimmed) {
    return buildDetailedError("The JSON file is empty.", [
      "The file contained no inference session data.",
      "Save the session again from the app, then retry the import.",
    ]);
  }

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!isRecord(parsed)) {
      return buildDetailedError("The JSON root value must be an object.", [
        "The app expects a JSON object, not an array, string, or number.",
        "If this file came from another tool, export it again as a plain object.",
      ]);
    }

    return parsed;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return buildDetailedError("The file is not valid JSON.", [
      `JSON.parse failed: ${message}`,
      "Check for trailing commas, unescaped quotes, or an accidentally edited file.",
    ]);
  }
};

const requiredConfigKeys: Array<keyof InferenceConfig> = [
  "baseUrl",
  "apiKey",
  "endpoint",
  "model",
  "timeoutMs",
  "temperature",
  "maxOutputTokens",
  "reasoningEffort",
  "maxRetries",
  "stopOnError",
  "limitRows",
  "rowLimit",
];

const validateInferenceConfig = (
  value: unknown,
): { config?: InferenceConfig; warnings: string[]; error?: PromptSessionImportError } => {
  if (!isRecord(value)) {
    return {
      warnings: [],
      error: buildDetailedError("The session config is missing or invalid.", [
        "The bundle must include a config object with the saved inference parameters.",
        "Re-export the session from the current app version and try again.",
      ]),
    };
  }

  const warnings: string[] = [];
  const missingKeys = requiredConfigKeys.filter((key) => !(key in value));
  if (missingKeys.length > 0) {
    return {
      warnings,
      error: buildDetailedError("The session config is incomplete.", [
        `Missing config fields: ${missingKeys.join(", ")}.`,
        "The file may have been truncated or created by an incompatible version.",
      ]),
    };
  }

  const baseUrl = coerceString(value.baseUrl);
  const apiKey = coerceString(value.apiKey);
  const endpoint = coerceString(value.endpoint);
  const model = coerceString(value.model);
  const timeoutMs = isFiniteNumber(value.timeoutMs) ? value.timeoutMs : null;
  const temperature = isFiniteNumber(value.temperature)
    ? value.temperature
    : null;
  const maxOutputTokens = isFiniteNumber(value.maxOutputTokens)
    ? value.maxOutputTokens
    : null;
  const reasoningEffort = coerceString(value.reasoningEffort);
  const maxRetries = isFiniteNumber(value.maxRetries) ? value.maxRetries : null;
  const stopOnError = isBoolean(value.stopOnError) ? value.stopOnError : null;
  const limitRows = isBoolean(value.limitRows) ? value.limitRows : null;
  const rowLimit = isFiniteNumber(value.rowLimit) ? value.rowLimit : null;

  const invalidFields = [
    ["baseUrl", baseUrl],
    ["apiKey", apiKey],
    ["endpoint", endpoint],
    ["model", model],
    ["timeoutMs", timeoutMs],
    ["temperature", temperature],
    ["maxOutputTokens", maxOutputTokens],
    ["reasoningEffort", reasoningEffort],
    ["maxRetries", maxRetries],
    ["stopOnError", stopOnError],
    ["limitRows", limitRows],
    ["rowLimit", rowLimit],
  ].filter(([, current]) => current === null);

  if (invalidFields.length > 0) {
    return {
      warnings,
      error: buildDetailedError("The session config contains invalid values.", [
        `Invalid config fields: ${invalidFields.map(([field]) => field).join(", ")}.`,
        "All config fields must match the saved inference settings data types.",
      ]),
    };
  }

  if (
    reasoningEffort !== "off" &&
    reasoningEffort !== "none" &&
    reasoningEffort !== "minimal" &&
    reasoningEffort !== "on" &&
    reasoningEffort !== "low" &&
    reasoningEffort !== "medium" &&
    reasoningEffort !== "high" &&
    reasoningEffort !== "xhigh"
  ) {
    return {
      warnings,
      error: buildDetailedError("The reasoning effort value is not recognized.", [
        `Received: ${reasoningEffort}.`,
        "Use one of: off, none, minimal, on, low, medium, high, xhigh.",
      ]),
    };
  }

  const resolvedBaseUrl = baseUrl as string;
  const resolvedApiKey = apiKey as string;
  const resolvedEndpoint = endpoint as string;
  const resolvedModel = model as string;
  const resolvedTimeoutMs = timeoutMs as number;
  const resolvedTemperature = temperature as number;
  const resolvedMaxOutputTokens = maxOutputTokens as number;
  const resolvedReasoningEffort =
    reasoningEffort as InferenceConfig["reasoningEffort"];
  const resolvedMaxRetries = maxRetries as number;
  const resolvedStopOnError = stopOnError as boolean;
  const resolvedLimitRows = limitRows as boolean;
  const resolvedRowLimit = rowLimit as number;

  const config: InferenceConfig = {
    baseUrl: resolvedBaseUrl,
    apiKey: resolvedApiKey,
    endpoint: resolvedEndpoint as InferenceConfig["endpoint"],
    model: resolvedModel,
    timeoutMs: resolvedTimeoutMs,
    temperature: resolvedTemperature,
    maxOutputTokens: resolvedMaxOutputTokens,
    reasoningEffort: resolvedReasoningEffort,
    maxRetries: resolvedMaxRetries,
    stopOnError: resolvedStopOnError,
    limitRows: resolvedLimitRows,
    rowLimit: resolvedRowLimit,
  };

  return { config, warnings };
};

const validateSession = (
  root: UnknownRecord,
): PromptSessionImportResult | PromptSessionImportError => {
  const warnings: string[] = [];
  const schemaName = coerceString(root.schema);
  const schemaVersionRaw = root.schemaVersion;
  const schemaVersion = isFiniteNumber(schemaVersionRaw)
    ? schemaVersionRaw
    : null;

  const promptRoot = isRecord(root.data) ? root.data : root;
  const systemPrompt = coerceString(promptRoot.systemPrompt);
  const promptTemplate = coerceString(promptRoot.promptTemplate);
  const systemPresetId = coerceString(promptRoot.systemPresetId);
  const formatterPresetId = coerceString(promptRoot.formatterPresetId);
  const selectedColumnsValue = promptRoot.selectedColumns;

  const missingPromptFields = [
    ["systemPrompt", systemPrompt],
    ["promptTemplate", promptTemplate],
  ].filter(([, value]) => value === null);

  if (missingPromptFields.length > 0) {
    return buildDetailedError("Could not load the prompt bundle.", [
      "The file did not contain both required prompt fields.",
      `Missing or non-string fields: ${missingPromptFields
        .map(([field]) => field)
        .join(", ")}.`,
    ]);
  }

  const configValidation = validateInferenceConfig(root.config);
  if (configValidation.error) {
    if (schemaVersion === null || schemaVersion < PROMPT_BUNDLE_SCHEMA_VERSION) {
      warnings.push(
        "This appears to be an older prompt-only export. The current inference settings were kept from the app because the file does not contain a valid config object.",
      );
    } else {
      return configValidation.error;
    }
  }

  if (schemaVersion === null) {
    warnings.push(
      "The file does not declare a numeric schemaVersion. It was treated as a legacy export for compatibility.",
    );
  } else if (schemaVersion > PROMPT_BUNDLE_SCHEMA_VERSION) {
    warnings.push(
      `The file was created with schemaVersion ${schemaVersion}, which is newer than this app's supported version ${PROMPT_BUNDLE_SCHEMA_VERSION}. The known fields loaded successfully, but any future-only fields were ignored.`,
    );
  }

  if (schemaName && schemaName !== PROMPT_BUNDLE_SCHEMA) {
    warnings.push(
      `The file schema name was "${schemaName}". The app ignored that value and loaded the known fields directly for compatibility.`,
    );
  }

  if (root.data && !isRecord(root.data)) {
    warnings.push(
      "The file contained a data field, but it was not an object. The app ignored that field and loaded the top-level prompt fields instead.",
    );
  }

  const selectedColumns = isStringArray(selectedColumnsValue)
    ? selectedColumnsValue
    : Array.isArray(selectedColumnsValue)
      ? selectedColumnsValue.filter(isString)
      : undefined;

  if (selectedColumnsValue !== undefined && !isStringArray(selectedColumnsValue)) {
    warnings.push(
      "Some selectedColumns entries were ignored because they were not strings.",
    );
  }

  if (configValidation.config) warnings.push(...configValidation.warnings);

  return {
    config: configValidation.config,
    systemPrompt: systemPrompt as string,
    promptTemplate: promptTemplate as string,
    systemPresetId: systemPresetId ?? undefined,
    formatterPresetId: formatterPresetId ?? undefined,
    selectedColumns,
    schemaVersion: schemaVersion ?? 0,
    warnings,
  };
};

export const createPromptBundle = (
  config: InferenceConfig,
  systemPrompt: string,
  promptTemplate: string,
  systemPresetId: string,
  formatterPresetId: string,
  selectedColumns: string[],
): PromptSessionBundle => ({
  schema: PROMPT_BUNDLE_SCHEMA,
  schemaVersion: PROMPT_BUNDLE_SCHEMA_VERSION,
  app: {
    name: packageJson.name,
    version: packageJson.version,
  },
  createdAt: new Date().toISOString(),
  config,
  systemPrompt,
  promptTemplate,
  systemPresetId,
  formatterPresetId,
  selectedColumns,
});

export const serializePromptBundle = (
  config: InferenceConfig,
  systemPrompt: string,
  promptTemplate: string,
  systemPresetId: string,
  formatterPresetId: string,
  selectedColumns: string[],
) => JSON.stringify(
  createPromptBundle(
    config,
    systemPrompt,
    promptTemplate,
    systemPresetId,
    formatterPresetId,
    selectedColumns,
  ),
  null,
  2,
);

export const parsePromptBundleText = (
  text: string,
): PromptSessionImportResult | PromptSessionImportError => {
  const parsed = parseJsonSafely(text);
  if (isPromptBundleImportError(parsed)) {
    return parsed;
  }

  return validateSession(parsed);
};

export const parsePromptBundleFile = async (
  file: File,
): Promise<PromptSessionImportResult | PromptSessionImportError> => {
  try {
    const text = await file.text();
    return parsePromptBundleText(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return buildDetailedError("Could not read the file.", [
      `The browser failed to read "${file.name}": ${message}`,
      "Check that the file is accessible and try again.",
    ]);
  }
};

export const isPromptBundleError = (
  value: PromptSessionImportResult | PromptSessionImportError,
): value is PromptSessionImportError => "title" in value;
