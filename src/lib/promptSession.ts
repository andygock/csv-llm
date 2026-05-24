import packageJson from "../../package.json";
import type {
  PromptSessionBundle,
  PromptSessionImportError,
  PromptSessionImportResult,
} from "../types";

const PROMPT_BUNDLE_SCHEMA = "csv-llm/prompt-bundle" as const;
const PROMPT_BUNDLE_SCHEMA_VERSION = 1;

type UnknownRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is UnknownRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isString = (value: unknown): value is string => typeof value === "string";

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const coerceString = (value: unknown): string | null =>
  isString(value) ? value : null;

const collectMissingFields = (fields: Array<[string, unknown]>) =>
  fields
    .filter(([, value]) => !isString(value))
    .map(([field]) => field);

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
      "The file contained no prompt data.",
      "Save the system prompt and prompt template again, then retry the import.",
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

const readPromptFields = (
  root: UnknownRecord,
): PromptSessionImportResult | PromptSessionImportError => {
  const warnings: string[] = [];
  const schemaName = coerceString(root.schema);
  const schemaVersionRaw = root.schemaVersion;
  const schemaVersion = isFiniteNumber(schemaVersionRaw)
    ? schemaVersionRaw
    : null;

  const legacyPromptRoot = isRecord(root.data) ? root.data : root;
  const systemPrompt = coerceString(legacyPromptRoot.systemPrompt);
  const promptTemplate = coerceString(legacyPromptRoot.promptTemplate);

  const missingFields = collectMissingFields([
    ["systemPrompt", systemPrompt],
    ["promptTemplate", promptTemplate],
  ]);

  if (missingFields.length > 0) {
    const lines = [
      "The file did not contain both required prompt fields.",
      `Missing or non-string fields: ${missingFields.join(", ")}.`,
    ];

    if (schemaName && schemaName !== PROMPT_BUNDLE_SCHEMA) {
      lines.push(
        `The file identified itself as "${schemaName}", which this app does not recognize.`,
      );
    }

    if (schemaVersion !== null && schemaVersion > PROMPT_BUNDLE_SCHEMA_VERSION) {
      lines.push(
        `It also reports schemaVersion ${schemaVersion}, which is newer than this app's supported version ${PROMPT_BUNDLE_SCHEMA_VERSION}.`,
      );
    }

    lines.push(
      "If the file was created by a newer app version, make sure the export still includes the plain systemPrompt and promptTemplate strings.",
    );

    return buildDetailedError("Could not load the prompt bundle.", lines);
  }

  const resolvedSystemPrompt = systemPrompt as string;
  const resolvedPromptTemplate = promptTemplate as string;

  if (schemaVersion === null) {
    warnings.push(
      "The file does not declare a numeric schemaVersion. It was treated as a legacy export for compatibility.",
    );
  } else if (schemaVersion > PROMPT_BUNDLE_SCHEMA_VERSION) {
    warnings.push(
      `The file was created with schemaVersion ${schemaVersion}, which is newer than this app's supported version ${PROMPT_BUNDLE_SCHEMA_VERSION}. The core prompt fields loaded successfully, but any extra fields were ignored.`,
    );
  }

  if (schemaName && schemaName !== PROMPT_BUNDLE_SCHEMA) {
    warnings.push(
      `The file schema name was "${schemaName}". The app ignored that value and loaded the prompt fields directly for compatibility.`,
    );
  }

  if (root.data && !isRecord(root.data)) {
    warnings.push(
      "The file contained a data field, but it was not an object. The app ignored that field and loaded the top-level prompt fields instead.",
    );
  }

  return {
    systemPrompt: resolvedSystemPrompt,
    promptTemplate: resolvedPromptTemplate,
    schemaVersion: schemaVersion ?? 0,
    warnings,
  };
};

export const createPromptBundle = (
  systemPrompt: string,
  promptTemplate: string,
): PromptSessionBundle => ({
  schema: PROMPT_BUNDLE_SCHEMA,
  schemaVersion: PROMPT_BUNDLE_SCHEMA_VERSION,
  app: {
    name: packageJson.name,
    version: packageJson.version,
  },
  createdAt: new Date().toISOString(),
  systemPrompt,
  promptTemplate,
});

export const serializePromptBundle = (
  systemPrompt: string,
  promptTemplate: string,
) => JSON.stringify(createPromptBundle(systemPrompt, promptTemplate), null, 2);

export const parsePromptBundleText = (
  text: string,
): PromptSessionImportResult | PromptSessionImportError => {
  const parsed = parseJsonSafely(text);
  if (isPromptBundleImportError(parsed)) {
    return parsed;
  }

  return readPromptFields(parsed);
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
