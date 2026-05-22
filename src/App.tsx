import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  exportSpreadsheet,
  parseSpreadsheetFile,
  spreadsheetFormatOptions,
  stripSpreadsheetExtension,
  type SpreadsheetFormat,
} from "./lib/csv";
import { HelpDialog } from "./components/HelpDialog";
import { StatPill } from "./components/StatPill";
import { StatPillRow } from "./components/StatPillRow";
import {
  fetchModels,
  inferSingleRow,
  streamInfer,
  extractFromResponsesApi,
} from "./lib/llm";
import { renderPromptTemplate } from "./lib/template";
import {
  DEFAULT_SYSTEM_PROMPT,
  DEFAULT_SYSTEM_PROMPT_PRESET,
  FORMATTER_PRESETS,
  SYSTEM_PROMPT_PRESETS,
} from "./data/presets";
import type {
  CsvRow,
  CurrentActivity,
  EndpointType,
  InferenceConfig,
  ModelInfo,
  ProcessLog,
  ProcessingState,
  ProcessingStats,
  PromptPreset,
  RowResult,
} from "./types";

const ENV_DEFAULTS = {
  baseUrl: import.meta.env.VITE_LLM_BASE_URL || "http://127.0.0.1:1234",
  endpoint:
    (import.meta.env.VITE_LLM_ENDPOINT as EndpointType | undefined) ||
    "responses",
  model: import.meta.env.VITE_LLM_MODEL || "",
  apiKey: import.meta.env.VITE_LLM_API_KEY || "",
  timeoutMs: Number(import.meta.env.VITE_LLM_TIMEOUT_MS || 120000),
};

const DEFAULT_TEMPLATE =
  FORMATTER_PRESETS[0]?.template ?? "{{selected_labelled}}";
const RECENT_LOG_LIMIT = 300;
const DEFAULT_RUN_ROW_LIMIT = 10;
const GITHUB_URL = "https://github.com/andygock/csv-llm";
const APP_TITLE = "CSV LLM Processor";
const endpointOptions: EndpointType[] = [
  "responses",
  "chat/completions",
  "completions",
];

const createInitialConfig = (): InferenceConfig => ({
  baseUrl: ENV_DEFAULTS.baseUrl,
  apiKey: ENV_DEFAULTS.apiKey,
  endpoint: ENV_DEFAULTS.endpoint,
  model: ENV_DEFAULTS.model,
  timeoutMs: Number.isFinite(ENV_DEFAULTS.timeoutMs)
    ? ENV_DEFAULTS.timeoutMs
    : 120000,
  temperature: 0.2,
  maxOutputTokens: 1024,
  reasoningEffort: "medium",
  maxRetries: 1,
  stopOnError: false,
  limitRows: false,
  rowLimit: DEFAULT_RUN_ROW_LIMIT,
});

const createInitialActivity = (): CurrentActivity => ({
  rowIndex: null,
  prompt: "",
  thinking: "",
  response: "",
  error: "",
});

const formatNow = () => new Date().toLocaleTimeString();
const sleep = (ms: number) =>
  new Promise((resolve) => window.setTimeout(resolve, ms));
const toLogId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const clampNumber = (value: number, fallback: number, min = 0) =>
  Number.isFinite(value) && value >= min ? value : fallback;
const getColumnHeadingSelectors = (preset: PromptPreset | undefined) =>
  preset?.columnHeadingSelectors
    ?.map((selector) => selector.trim())
    .filter(Boolean) ?? [];
const presetHasColumnHeadingSelectors = (preset: PromptPreset) =>
  getColumnHeadingSelectors(preset).length > 0;

const inferenceHelp = {
  baseUrl: (
    <>
      <p>
        The root URL for the LLM server, for example{" "}
        <code>http://127.0.0.1:1234</code>.
      </p>
      <p>All requests are sent relative to this address.</p>
    </>
  ),
  endpoint: (
    <>
      <p>Selects which API shape the app should call.</p>
      <p>
        <strong>Responses</strong> is the current default for new projects. It
        is the most capable OpenAI API shape and supports text, images, tools,
        and structured outputs. See the{" "}
        <a
          href="https://platform.openai.com/docs/api-reference/responses/retrieve"
          rel="noreferrer"
          target="_blank"
        >
          Responses API reference
        </a>{" "}
        and{" "}
        <a
          href="https://platform.openai.com/docs/guides/responses-vs-chat-completions"
          rel="noreferrer"
          target="_blank"
        >
          migration guide
        </a>
        .
      </p>
      <p>
        <strong>Chat Completions</strong> is the older message-based API. Use it
        when your server expects a <code>messages</code> array or when you are
        maintaining an existing integration. OpenAI recommends Responses for new
        work. See the{" "}
        <a
          href="https://platform.openai.com/docs/api-reference/chat/create-chat-completion"
          rel="noreferrer"
          target="_blank"
        >
          Chat Completions reference
        </a>
        .
      </p>
      <p>
        <strong>Completions</strong> is the legacy prompt-based API. It sends a
        single freeform <code>prompt</code> string instead of chat messages and
        is mainly kept for older instruct-style models. See the{" "}
        <a
          href="https://platform.openai.com/docs/guides/completions"
          rel="noreferrer"
          target="_blank"
        >
          Completions guide
        </a>
        .
      </p>
    </>
  ),
  model: (
    <>
      <p>The exact model identifier exposed by the provider.</p>
      <p>
        If the server supports model listing, this field can be filled from the
        refresh action.
      </p>
    </>
  ),
  apiKey: (
    <>
      <p>Optional authentication token used when the server requires one.</p>
      <p>Leave this blank when your endpoint does not need authorization.</p>
    </>
  ),
  timeoutMs: (
    <>
      <p>How long to wait for each request before treating it as failed.</p>
      <p>Increase this if your model is slow to respond.</p>
    </>
  ),
  temperature: (
    <>
      <p>Controls how random the output is.</p>
      <p>Lower values are more deterministic. Higher values are more varied.</p>
    </>
  ),
  maxOutputTokens: (
    <>
      <p>Caps the number of tokens the model can generate in one response.</p>
      <p>Raise this when your rows need longer answers.</p>
    </>
  ),
  reasoningEffort: (
    <>
      <p>
        Hints how much effort the model should spend when the endpoint supports
        reasoning controls.
      </p>
      <p>Some providers ignore this setting entirely.</p>
    </>
  ),
  maxRetries: (
    <>
      <p>How many extra attempts to make when a row fails.</p>
      <p>Each retry re-runs the row from scratch.</p>
    </>
  ),
  stopOnError: (
    <>
      <p>Stops the whole run as soon as one row fails.</p>
      <p>
        Turn this off if you want later rows to continue even when one row
        errors.
      </p>
    </>
  ),
  limitRows: (
    <>
      <p>Runs only the first few rows instead of the whole file.</p>
      <p>
        This is useful for testing prompt changes before processing everything.
      </p>
    </>
  ),
} as const;

export default function App() {
  const [config, setConfig] = useState<InferenceConfig>(createInitialConfig);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState("");

  const [fileName, setFileName] = useState("");
  const [inputFormat, setInputFormat] = useState<SpreadsheetFormat>("csv");
  const [exportFormat, setExportFormat] = useState<SpreadsheetFormat>("csv");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<CsvRow[]>([]);
  const [selectedColumns, setSelectedColumns] = useState<string[]>([]);
  const [displaySelectedOnly, setDisplaySelectedOnly] = useState<boolean>(true);
  const [spreadsheetWarnings, setSpreadsheetWarnings] = useState<string[]>([]);

  const [systemPrompt, setSystemPrompt] = useState(DEFAULT_SYSTEM_PROMPT);
  const [promptTemplate, setPromptTemplate] = useState(DEFAULT_TEMPLATE);
  const [systemPresetId, setSystemPresetId] = useState(
    DEFAULT_SYSTEM_PROMPT_PRESET?.id ?? "",
  );
  const [formatterPresetId, setFormatterPresetId] = useState(
    FORMATTER_PRESETS[0]?.id ?? "",
  );

  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [stats, setStats] = useState<ProcessingStats>({
    processed: 0,
    success: 0,
    failed: 0,
    total: 0,
    currentRowIndex: null,
  });
  const [tokenStats, setTokenStats] = useState<
    import("./types").ProcessingTokenStats
  >({
    totalPromptTokens: 0,
    totalCompletionTokens: 0,
    totalTokens: 0,
    totalCachedTokens: 0,
    totalBytesIn: 0,
    totalBytesOut: 0,
    perRowTokens: [],
    tokensAvailable: false,
    totalDurationMs: 0,
    perRowDurations: [],
  });
  const [activity, setActivity] = useState<CurrentActivity>(
    createInitialActivity,
  );
  const [logs, setLogs] = useState<ProcessLog[]>([]);
  const [globalError, setGlobalError] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [refreshingRowIndex, setRefreshingRowIndex] = useState<number | null>(
    null,
  );

  const [theme, setTheme] = useState<"dark" | "light">(() => {
    try {
      const saved = localStorage.getItem("theme");
      if (saved === "light" || saved === "dark") return saved;
      // Default to dark theme when no stored preference
      return "dark";
    } catch {
      return "dark";
    }
  });

  const shouldPauseRef = useRef(false);
  const shouldCancelRef = useRef(false);
  const runningRef = useRef(false);
  const shouldScrollPreviewRef = useRef(false);
  const firstPreviewRowRef = useRef<HTMLTableRowElement | null>(null);

  const responseColumnExists = useMemo(
    () => headers.includes("response"),
    [headers],
  );

  // Keep the preview aligned with the full loaded sheet so live updates are
  // visible without hiding later rows behind an artificial cap.
  const previewRows = rows;

  const displayedHeaders = useMemo(() => {
    if (displaySelectedOnly) {
      if (selectedColumns.length > 0) {
        const cols = [...selectedColumns];
        if (!cols.includes("response")) cols.push("response");
        return cols;
      }
      return ["response"];
    }
    return headers;
  }, [displaySelectedOnly, selectedColumns, headers]);

  const addLog = useCallback(
    (message: string, level: ProcessLog["level"] = "info") => {
      setLogs((current) => {
        const next = [
          { id: toLogId(), at: formatNow(), level, message },
          ...current,
        ];
        return next.slice(0, RECENT_LOG_LIMIT);
      });
    },
    [],
  );

  const applyPresetColumnHeadingSelectors = useCallback(
    (preset: PromptPreset, availableColumns: string[]) => {
      const selectors = getColumnHeadingSelectors(preset);
      if (selectors.length === 0) return false;

      if (availableColumns.length === 0) {
        setSelectedColumns([]);
        addLog(
          `Preset "${preset.label}" includes spreadsheet column heading selectors. They will auto-select after a spreadsheet is loaded.`,
          "warn",
        );
        return true;
      }

      const selected = availableColumns.filter((column) =>
        selectors.includes(column),
      );
      const missing = selectors.filter(
        (selector) => !availableColumns.includes(selector),
      );

      setSelectedColumns(selected);

      if (selected.length === 0) {
        addLog(
          `Preset "${preset.label}" includes spreadsheet column heading selectors, but none matched the loaded spreadsheet.`,
          "warn",
        );
        return true;
      }

      const missingSuffix =
        missing.length > 0 ? ` Missing: ${missing.join(", ")}.` : "";
      addLog(
        `Preset "${preset.label}" auto-selected ${selected.length} spreadsheet column${selected.length === 1 ? "" : "s"}.${missingSuffix}`,
        missing.length > 0 ? "warn" : "success",
      );
      return true;
    },
    [addLog],
  );

  const resetProcessingState = useCallback(() => {
    shouldPauseRef.current = false;
    shouldCancelRef.current = false;
    runningRef.current = false;
    setProcessingState("idle");
    setStats((current) => ({ ...current, currentRowIndex: null }));
    setActivity((current) => ({ ...current, rowIndex: null }));
  }, []);

  const applyEnvDefaults = useCallback(() => {
    setConfig((current) => ({
      ...current,
      baseUrl: ENV_DEFAULTS.baseUrl,
      endpoint: ENV_DEFAULTS.endpoint,
      model: ENV_DEFAULTS.model,
      apiKey: ENV_DEFAULTS.apiKey,
      timeoutMs: ENV_DEFAULTS.timeoutMs,
    }));
    addLog(
      "Loaded inference defaults from Vite environment variables.",
      "success",
    );
  }, [addLog]);

  const refreshModels = useCallback(async () => {
    setModelsLoading(true);
    setModelsError("");

    try {
      const foundModels = await fetchModels(
        config.baseUrl,
        config.apiKey,
        config.timeoutMs,
      );
      setModels(foundModels);
      setConfig((current) => {
        if (current.model || !foundModels[0]?.id) return current;
        return { ...current, model: foundModels[0].id };
      });
      addLog(
        `Fetched ${foundModels.length} model${foundModels.length === 1 ? "" : "s"}.`,
        "success",
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unknown model fetch error.";
      setModelsError(message);
      addLog(message, "error");
    } finally {
      setModelsLoading(false);
    }
  }, [addLog, config.apiKey, config.baseUrl, config.timeoutMs]);

  useEffect(() => {
    void refreshModels();
  }, [refreshModels]);

  useEffect(() => {
    try {
      document.documentElement.setAttribute("data-theme", theme);
      localStorage.setItem("theme", theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    // Keep the browser tab title aligned with the active run progress.
    // stats.total is already capped by the user-selected row limit.
    if (processingState === "running" || processingState === "paused") {
      const totalRows = Math.max(stats.total, 0);
      const completedPct =
        totalRows > 0
          ? Math.min(100, Math.round((stats.processed / totalRows) * 100))
          : 0;
      document.title = `${completedPct}% - ${APP_TITLE}`;
      return;
    }

    document.title = APP_TITLE;
  }, [processingState, stats.processed, stats.total]);

  useEffect(() => {
    if (!shouldScrollPreviewRef.current) return;
    if (processingState !== "running" || previewRows.length === 0) return;

    shouldScrollPreviewRef.current = false;

    const targetRow = firstPreviewRowRef.current;
    if (!targetRow) return;

    window.requestAnimationFrame(() => {
      targetRow.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }, [previewRows.length, processingState]);

  const handleParsedSpreadsheet = useCallback(
    async (file: File) => {
      resetProcessingState();
      setGlobalError("");
      setActivity(createInitialActivity());

      try {
        const parsed = await parseSpreadsheetFile(file);
        const nextRows = parsed.rows.map((row) => ({
          ...row,
          response: row.response ?? "",
        }));
        const nextHeaders = parsed.headers.includes("response")
          ? parsed.headers
          : [...parsed.headers, "response"];
        const selectableHeaders = parsed.headers.filter(
          (header) => header !== "response",
        );

        setFileName(file.name);
        setInputFormat(parsed.format);
        setExportFormat(parsed.format);
        setHeaders(nextHeaders);
        setRows(nextRows);
        const currentPreset = SYSTEM_PROMPT_PRESETS.find(
          (item) => item.id === systemPresetId,
        );
        if (
          !currentPreset ||
          !applyPresetColumnHeadingSelectors(currentPreset, selectableHeaders)
        ) {
          setSelectedColumns([]);
        }
        setSpreadsheetWarnings(parsed.warnings);
        setStats({
          processed: 0,
          success: 0,
          failed: 0,
          total: nextRows.length,
          currentRowIndex: null,
        });
        setTokenStats({
          totalPromptTokens: 0,
          totalCompletionTokens: 0,
          totalTokens: 0,
          totalCachedTokens: 0,
          totalBytesIn: 0,
          totalBytesOut: 0,
          perRowTokens: [],
          tokensAvailable: false,
          totalDurationMs: 0,
          perRowDurations: [],
        });

        addLog(
          `Loaded ${file.name} as ${parsed.formatLabel} with ${nextRows.length} row${nextRows.length === 1 ? "" : "s"}.`,
          "success",
        );
        if (parsed.warnings.length > 0) {
          parsed.warnings.forEach((warning) => addLog(warning, "warn"));
        }
        if (parsed.headers.includes("response")) {
          addLog(
            "Input spreadsheet already contains a response column. Existing values will be reused and can be overwritten.",
            "warn",
          );
        }
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unknown spreadsheet parse error.";
        setGlobalError(message);
        addLog(message, "error");
      }
    },
    [
      addLog,
      applyPresetColumnHeadingSelectors,
      resetProcessingState,
      systemPresetId,
    ],
  );

  const handleFileInput = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) return;
      await handleParsedSpreadsheet(file);
      event.target.value = "";
    },
    [handleParsedSpreadsheet],
  );

  const onDrop = useCallback(
    async (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setDragActive(false);
      const file = event.dataTransfer.files?.[0];
      if (!file) return;
      await handleParsedSpreadsheet(file);
    },
    [handleParsedSpreadsheet],
  );

  const toggleSelectedColumn = useCallback((column: string) => {
    setSelectedColumns((current) =>
      current.includes(column)
        ? current.filter((item) => item !== column)
        : [...current, column],
    );
  }, []);

  const inferRowResponse = useCallback(
    async (rowIndex: number, row: CsvRow, rowCount?: number) => {
      const prompt = renderPromptTemplate(promptTemplate, row, selectedColumns);
      const rowLabel = rowCount
        ? `${rowIndex + 1}/${rowCount}`
        : `${rowIndex + 1}`;
      const originalResponse = row.response ?? "";

      setGlobalError("");
      setRefreshingRowIndex(rowIndex);
      setActivity({
        rowIndex,
        prompt,
        thinking: "",
        response: "",
        error: "",
      });
      addLog(`Row ${rowLabel}: sending request.`, "info");

      const startTime = performance.now();
      let lastError = "";

      try {
        for (let attempt = 0; attempt <= config.maxRetries; attempt += 1) {
          try {
            let result: RowResult | null = null;

            if (config.endpoint === "responses" && attempt === 0) {
              try {
                let lastParsed: RowResult | null = null;
                let lastFull = "";

                await new Promise<void>((resolve, reject) => {
                  const onDelta = (
                    delta: string,
                    full: string,
                    raw?: Record<string, unknown>,
                  ) => {
                    lastFull = full;
                    if (raw) {
                      lastParsed = extractFromResponsesApi(raw);
                    }

                    setActivity((current) => ({
                      ...current,
                      response: full,
                      thinking: lastParsed
                        ? lastParsed.thinkingText
                        : current.thinking,
                    }));

                    setRows((current) =>
                      current.map((currentRow, index) =>
                        index === rowIndex
                          ? { ...currentRow, response: full }
                          : currentRow,
                      ),
                    );
                  };

                  const onComplete = (
                    _full: string,
                    raw?: Record<string, unknown>,
                  ) => {
                    if (raw) {
                      lastParsed = extractFromResponsesApi(raw);
                    }
                    resolve();
                  };

                  const onError = (err: Error) => {
                    reject(err);
                  };

                  void streamInfer(
                    config,
                    systemPrompt,
                    prompt,
                    onDelta,
                    onComplete,
                    onError,
                  );
                });

                const lastParsedResult = lastParsed as RowResult | null;
                const finalText = lastFull || (row.response ?? "");
                result = {
                  responseText: finalText,
                  thinkingText: lastParsedResult?.thinkingText ?? "",
                  raw: lastParsedResult?.raw ?? {},
                  tokens: lastParsedResult?.tokens,
                } as RowResult;
              } catch (err) {
                addLog(
                  `Row ${rowLabel}: streaming failed, falling back: ${err instanceof Error ? err.message : String(err)}`,
                  "warn",
                );
              }
            }

            if (!result) {
              result = await inferSingleRow(config, systemPrompt, prompt);
            }

            setRows((current) =>
              current.map((currentRow, index) =>
                index === rowIndex
                  ? {
                      ...currentRow,
                      response: result.responseText,
                    }
                  : currentRow,
              ),
            );
            setActivity({
              rowIndex,
              prompt,
              thinking: result.thinkingText,
              response: result.responseText,
              error: "",
            });

            const duration = Math.round(performance.now() - startTime);
            result.durationMs = duration;
            addLog(`Row ${rowLabel}: success.`, "success");
            return result;
          } catch (error) {
            lastError =
              error instanceof Error
                ? error.message
                : "Unknown inference error.";
            setActivity({
              rowIndex,
              prompt,
              thinking: "",
              response: "",
              error: lastError,
            });

            if (attempt < config.maxRetries) {
              addLog(
                `Row ${rowLabel}: retry ${attempt + 1} after error: ${lastError}`,
                "warn",
              );
              await sleep(400);
            }
          }
        }

        // If every attempt fails, restore the previous visible value for
        // targeted refreshes and preserve the cleared state for fresh runs.
        setRows((current) =>
          current.map((currentRow, index) =>
            index === rowIndex
              ? {
                  ...currentRow,
                  response: originalResponse,
                }
              : currentRow,
          ),
        );

        throw new Error(lastError || "Unknown inference error.");
      } finally {
        setRefreshingRowIndex((current) =>
          current === rowIndex ? null : current,
        );
      }
    },
    [addLog, config, promptTemplate, selectedColumns, systemPrompt],
  );

  const clearResponses = useCallback(() => {
    setRows((current) => current.map((row) => ({ ...row, response: "" })));
    setStats((current) => ({
      ...current,
      processed: 0,
      success: 0,
      failed: 0,
      currentRowIndex: null,
    }));
    setActivity(createInitialActivity());
    setLogs([]);
    setGlobalError("");
    resetProcessingState();
  }, [resetProcessingState]);

  const validateBeforeRun = useCallback(() => {
    if (rows.length === 0)
      return "Load a spreadsheet before starting processing.";
    if (selectedColumns.length === 0)
      return "Select at least one input column.";
    if (!config.baseUrl.trim()) return "Base URL is required.";
    if (!config.model.trim()) return "Select or enter a model.";
    if (!promptTemplate.trim()) return "Prompt template cannot be empty.";
    return "";
  }, [
    config.baseUrl,
    config.model,
    promptTemplate,
    rows.length,
    selectedColumns.length,
  ]);

  const processRows = useCallback(
    async (runRows: CsvRow[] = rows) => {
      const validationError = validateBeforeRun();
      if (validationError) {
        setGlobalError(validationError);
        addLog(validationError, "error");
        return;
      }

      // Snapshot the target row count at run start so edits to the limit control
      // while processing cannot change the active loop unexpectedly.
      const rowsToProcess = config.limitRows
        ? Math.min(runRows.length, Math.max(1, Math.floor(config.rowLimit)))
        : runRows.length;
      shouldPauseRef.current = false;
      shouldCancelRef.current = false;
      runningRef.current = true;
      setGlobalError("");
      setProcessingState("running");
      setStats((current) => ({ ...current, total: rowsToProcess }));
      addLog(
        config.limitRows
          ? `Processing started for first ${rowsToProcess} row${rowsToProcess === 1 ? "" : "s"}.`
          : "Processing started.",
        "info",
      );

      let processed = 0;
      let success = 0;
      let failed = 0;

      for (let rowIndex = 0; rowIndex < rowsToProcess; rowIndex += 1) {
        if (shouldCancelRef.current) {
          runningRef.current = false;
          setProcessingState("cancelled");
          setStats((current) => ({
            ...current,
            processed,
            success,
            failed,
            currentRowIndex: null,
          }));
          setActivity((current) => ({
            ...current,
            rowIndex: null,
            error: "Cancelled by user.",
          }));
          addLog("Processing cancelled.", "warn");
          return;
        }

        while (shouldPauseRef.current) {
          runningRef.current = false;
          setProcessingState("paused");
          await sleep(120);
          if (shouldCancelRef.current) break;
        }

        if (shouldCancelRef.current) {
          runningRef.current = false;
          setProcessingState("cancelled");
          setStats((current) => ({
            ...current,
            processed,
            success,
            failed,
            currentRowIndex: null,
          }));
          setActivity((current) => ({
            ...current,
            rowIndex: null,
            error: "Cancelled by user.",
          }));
          addLog("Processing cancelled.", "warn");
          return;
        }

        runningRef.current = true;
        setProcessingState("running");

        const row = runRows[rowIndex];
        setStats((current) => ({ ...current, currentRowIndex: rowIndex }));

        try {
          const result = await inferRowResponse(rowIndex, row, rowsToProcess);
          processed += 1;
          success += 1;
          setStats((current) => ({
            ...current,
            processed,
            success,
            failed,
            currentRowIndex: rowIndex,
          }));

          try {
            const bIn = (result.bytesIn ?? 0) as number;
            const bOut = (result.bytesOut ?? 0) as number;

            const hasTokenUsage =
              result.tokens?.input_tokens != null ||
              result.tokens?.output_tokens != null ||
              result.tokens?.prompt_tokens != null ||
              result.tokens?.completion_tokens != null ||
              result.tokens?.total_tokens != null ||
              result.tokens?.cached_tokens != null ||
              result.tokens?.reasoning_tokens != null;

            const inputTokens =
              result.tokens?.input_tokens ?? result.tokens?.prompt_tokens ?? 0;
            const outputTokens =
              result.tokens?.output_tokens ??
              result.tokens?.completion_tokens ??
              0;
            const totalTokens =
              result.tokens?.total_tokens ??
              (hasTokenUsage ? inputTokens + outputTokens : 0);
            const cachedTokens = result.tokens?.cached_tokens ?? 0;

            setTokenStats((current) => ({
              totalPromptTokens: hasTokenUsage
                ? current.totalPromptTokens + inputTokens
                : current.totalPromptTokens,
              totalCompletionTokens: hasTokenUsage
                ? current.totalCompletionTokens + outputTokens
                : current.totalCompletionTokens,
              totalTokens: hasTokenUsage
                ? current.totalTokens + totalTokens
                : current.totalTokens,
              totalCachedTokens: hasTokenUsage
                ? current.totalCachedTokens + cachedTokens
                : current.totalCachedTokens,
              totalBytesIn: current.totalBytesIn + bIn,
              totalBytesOut: current.totalBytesOut + bOut,
              perRowTokens: hasTokenUsage
                ? [...current.perRowTokens, totalTokens]
                : current.perRowTokens,
              tokensAvailable: current.tokensAvailable || hasTokenUsage,
              totalDurationMs:
                (current.totalDurationMs ?? 0) + (result.durationMs ?? 0),
              perRowDurations: [
                ...(current.perRowDurations ?? []),
                result.durationMs ?? 0,
              ],
            }));
          } catch {
            // ignore aggregation errors
          }
        } catch (error) {
          const lastError =
            error instanceof Error ? error.message : "Unknown inference error.";

          processed += 1;
          failed += 1;
          setStats((current) => ({
            ...current,
            processed,
            success,
            failed,
            currentRowIndex: rowIndex,
          }));
          addLog(
            `Row ${rowIndex + 1}/${rowsToProcess}: failed. ${lastError}`,
            "error",
          );
          if (config.stopOnError) {
            runningRef.current = false;
            setProcessingState("error");
            setGlobalError(lastError);
            return;
          }
        }
      }

      runningRef.current = false;
      setProcessingState("completed");
      setStats((current) => ({
        ...current,
        processed,
        success,
        failed,
        currentRowIndex: null,
      }));
      setActivity((current) => ({ ...current, rowIndex: null }));
      addLog("Processing completed.", "success");
    },
    [
      addLog,
      config,
      promptTemplate,
      selectedColumns,
      systemPrompt,
      validateBeforeRun,
      rows,
    ],
  );

  const handleStart = useCallback(async () => {
    if (processingState === "running") return;
    if (processingState === "paused") {
      shouldPauseRef.current = false;
      setProcessingState("running");
      addLog("Resumed processing.", "info");
      return;
    }
    // Starting a fresh run should clear any prior responses so the preview
    // table reflects only the current inference pass.
    const clearedRows = rows.map((row) => ({ ...row, response: "" }));
    setRows(clearedRows);
    setStats((current) => ({
      ...current,
      processed: 0,
      success: 0,
      failed: 0,
      currentRowIndex: null,
    }));
    setActivity(createInitialActivity());
    // Clear previous token statistics when starting a new run
    setTokenStats({
      totalPromptTokens: 0,
      totalCompletionTokens: 0,
      totalTokens: 0,
      totalCachedTokens: 0,
      totalBytesIn: 0,
      totalBytesOut: 0,
      perRowTokens: [],
      tokensAvailable: false,
      totalDurationMs: 0,
      perRowDurations: [],
    });
    // Scroll the preview into view on a fresh start so the user can watch
    // the live response updates as they appear in the first row.
    shouldScrollPreviewRef.current = true;
    await processRows(clearedRows);
  }, [addLog, processRows, processingState, rows]);

  const handleRegenerateRow = useCallback(
    async (rowIndex: number) => {
      if (processingState === "running" || processingState === "paused") {
        addLog(
          "Finish the current run before regenerating a single row.",
          "warn",
        );
        return;
      }

      const row = rows[rowIndex];
      if (!row) return;

      try {
        await inferRowResponse(rowIndex, row);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown inference error.";
        addLog(`Row ${rowIndex + 1}: failed. ${message}`, "error");
        setGlobalError(message);
      }
    },
    [addLog, inferRowResponse, processingState, rows],
  );

  const handlePause = useCallback(() => {
    if (processingState !== "running") return;
    shouldPauseRef.current = true;
    addLog("Pause requested. Current row will finish first.", "warn");
  }, [addLog, processingState]);

  const handleCancel = useCallback(() => {
    if (processingState !== "running" && processingState !== "paused") return;
    shouldCancelRef.current = true;
    shouldPauseRef.current = false;
    addLog(
      "Cancel requested. Current row will stop at the next safe checkpoint.",
      "warn",
    );
  }, [addLog, processingState]);

  const downloadOutput = useCallback(() => {
    if (rows.length === 0 || headers.length === 0) return;
    const exported = exportSpreadsheet(headers, rows, exportFormat);
    const blob = new Blob([exported.data], { type: exported.mimeType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    const baseName = stripSpreadsheetExtension(fileName) || "output";
    anchor.href = url;
    anchor.download = `${baseName}-with-response.${exported.extension}`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    addLog(`Downloaded output as ${exported.formatLabel}.`, "success");
  }, [addLog, exportFormat, fileName, headers, rows]);

  const processedPct =
    stats.total > 0 ? Math.round((stats.processed / stats.total) * 100) : 0;
  const remaining = Math.max(stats.total - stats.processed, 0);
  const selectableColumns = useMemo(
    () => headers.filter((header) => header !== "response"),
    [headers],
  );
  const selectedSystemPreset = useMemo(
    () => SYSTEM_PROMPT_PRESETS.find((item) => item.id === systemPresetId),
    [systemPresetId],
  );
  const selectedSystemPresetColumnHeadingSelectors =
    getColumnHeadingSelectors(selectedSystemPreset);

  const usedRowsWithUsage = tokenStats.perRowTokens.length;
  const avgTokensPerRow =
    usedRowsWithUsage > 0
      ? Math.round(tokenStats.totalTokens / usedRowsWithUsage)
      : 0;
  const minTokensPerRow =
    usedRowsWithUsage > 0 ? Math.min(...tokenStats.perRowTokens) : 0;
  const maxTokensPerRow =
    usedRowsWithUsage > 0 ? Math.max(...tokenStats.perRowTokens) : 0;

  const usedRowsWithDurations = tokenStats.perRowDurations?.length ?? 0;
  const avgDurationMs =
    usedRowsWithDurations > 0
      ? Math.round((tokenStats.totalDurationMs ?? 0) / usedRowsWithDurations)
      : 0;
  const minDurationMs =
    usedRowsWithDurations > 0
      ? Math.min(...(tokenStats.perRowDurations ?? []))
      : 0;
  const maxDurationMs =
    usedRowsWithDurations > 0
      ? Math.max(...(tokenStats.perRowDurations ?? []))
      : 0;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <h1>Spreadsheet and CSV LLM Processor</h1>
          <p>
            Local desktop workflow for row-by-row spreadsheet inference through
            any LLM API.
          </p>
        </div>
        <div className="status-strip">
          <span className={`pill state-${processingState}`}>
            {processingState}
          </span>
          <span className="pill">total rows {stats.total}</span>
          <span className="pill">processed {stats.processed}</span>
          <span className="pill">remaining {remaining}</span>
          <span className="pill">succeeded {stats.success}</span>
          <span className="pill">failed {stats.failed}</span>
        </div>
        <button
          className="theme-toggle"
          type="button"
          aria-label="Toggle theme"
          title="Toggle theme"
          onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
          aria-pressed={theme === "light"}
        >
          {theme === "dark" ? "☀️" : "🌙"}
        </button>
      </header>

      <main className="layout-grid">
        <section className="panel stack gap-10">
          <div className="panel-header">
            <h2>Input</h2>
            <span className="muted mono">
              {fileName
                ? `${fileName} -> ${inputFormat.toUpperCase()}`
                : "No file loaded"}
            </span>
          </div>

          <div
            className={`dropzone ${dragActive ? "active" : ""}`}
            onDragEnter={(event) => {
              event.preventDefault();
              setDragActive(true);
            }}
            onDragOver={(event) => {
              event.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={(event) => {
              event.preventDefault();
              setDragActive(false);
            }}
            onDrop={onDrop}
          >
            <div className="dropzone-copy">
              <strong>Drop spreadsheet here</strong>
              <span>or use the file picker</span>
            </div>
            <label className="button secondary">
              <input
                type="file"
                accept=".csv,.tsv,.txt,.xlsx,.xls,.xlsm,.xlsb,.ods,.fods,.html,.htm,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/vnd.oasis.opendocument.spreadsheet"
                onChange={handleFileInput}
                hidden
              />
              Select spreadsheet
            </label>
          </div>

          {spreadsheetWarnings.length > 0 ? (
            <div className="notice warn">
              <strong>Spreadsheet warnings</strong>
              <ul>
                {spreadsheetWarnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="panel-header">
            <h2>Columns</h2>
            <div className="inline-actions">
              <span className="muted mono">
                selected {selectedColumns.length}
              </span>
              <button
                className="button secondary"
                type="button"
                onClick={() => setSelectedColumns(selectableColumns)}
                disabled={
                  selectableColumns.length === 0 ||
                  selectedColumns.length === selectableColumns.length
                }
              >
                Select all
              </button>
              <button
                className="button secondary"
                type="button"
                onClick={() => setSelectedColumns([])}
                disabled={
                  selectableColumns.length === 0 || selectedColumns.length === 0
                }
              >
                Unselect all
              </button>
            </div>
          </div>

          <div className="checkbox-grid compact-columns">
            {selectableColumns.length === 0 ? (
              <div className="muted">Load a spreadsheet to choose columns.</div>
            ) : null}
            {selectableColumns.map((column) => (
              <label key={column} className="checkbox-item mono">
                <input
                  type="checkbox"
                  checked={selectedColumns.includes(column)}
                  onChange={() => toggleSelectedColumn(column)}
                />
                <span>{column}</span>
              </label>
            ))}
          </div>

          {responseColumnExists ? (
            <div className="notice info">
              The output column is fixed as <code>response</code>.
            </div>
          ) : null}

          <div className="notice info stats-panel">
            <div className="stats-panel-header">
              <strong>Stats</strong>
              <HelpDialog
                title="Stats labels"
                buttonLabel="Help for stats labels"
              >
                <ul>
                  <li>
                    <code>total tokens</code> = all prompt plus completion
                    tokens
                  </li>
                  <li>
                    <code>input tokens</code> = tokens sent to the model
                  </li>
                  <li>
                    <code>output tokens</code> = tokens returned by the
                    model
                  </li>
                  <li>
                    <code>cached tokens</code> = reused input tokens reported
                    by the Responses API
                  </li>
                  <li>
                    <code>rows with usage</code> = rows that produced token
                    or byte stats
                  </li>
                  <li>
                    <code>tokens/row</code> = average tokens per processed row
                  </li>
                  <li>
                    <code>token min/max</code> = smallest and largest
                    per-row token count
                  </li>
                  <li>
                    <code>input bytes</code> = bytes read by the app
                  </li>
                  <li>
                    <code>output bytes</code> = bytes written by the app
                  </li>
                  <li>
                    <code>total ms</code> = total run duration in milliseconds
                  </li>
                  <li>
                    <code>ms/row</code> = average milliseconds per row
                  </li>
                  <li>
                    <code>duration min/max</code> = shortest and longest row
                    times
                  </li>
                </ul>
              </HelpDialog>
            </div>
            {tokenStats.perRowTokens.length === 0 &&
            (tokenStats.perRowDurations ?? []).length === 0 ? (
              <div className="muted">No stats available.</div>
            ) : (
              <>
                {!tokenStats.tokensAvailable ? (
                  <div className="muted">
                    Token usage is not available for this run.
                  </div>
                ) : (
                  <StatPillRow title="Token usage summary">
                    <StatPill
                      label="total tokens"
                      value={tokenStats.totalTokens}
                    />
                    <StatPill
                      label="input tokens"
                      value={tokenStats.totalPromptTokens}
                    />
                    <StatPill
                      label="output tokens"
                      value={tokenStats.totalCompletionTokens}
                    />
                    <StatPill
                      label="cached tokens"
                      value={tokenStats.totalCachedTokens}
                    />
                    <StatPill label="rows with usage" value={usedRowsWithUsage} />
                    <StatPill label="tokens/row" value={avgTokensPerRow} />
                    <StatPill
                      label="token min/max"
                      value={`${minTokensPerRow}/${maxTokensPerRow}`}
                    />
                    <StatPill label="input bytes" value={tokenStats.totalBytesIn} />
                    <StatPill
                      label="output bytes"
                      value={tokenStats.totalBytesOut}
                    />
                    <StatPill
                      label="total ms"
                      value={tokenStats.totalDurationMs ?? 0}
                    />
                    <StatPill label="ms/row" value={avgDurationMs} />
                    <StatPill
                      label="duration min/max"
                      value={`${minDurationMs}/${maxDurationMs}`}
                    />
                  </StatPillRow>
                )}
              </>
            )}
          </div>
        </section>

        <section className="panel stack gap-10">
          <div className="panel-header">
            <h2>Inference</h2>
            <div className="inline-actions">
              <button
                className="button secondary"
                onClick={applyEnvDefaults}
                type="button"
              >
                Use env
              </button>
              <button
                className="button secondary"
                onClick={() => void refreshModels()}
                type="button"
                disabled={modelsLoading}
              >
                {modelsLoading ? "Refreshing…" : "Refresh models"}
              </button>
            </div>
          </div>

          <div className="form-grid compact">
            <label>
              <span className="field-label-row">
                <span>Base URL</span>
                <HelpDialog title="Base URL">
                  {inferenceHelp.baseUrl}
                </HelpDialog>
              </span>
              <input
                value={config.baseUrl}
                onChange={(event) =>
                  setConfig((current) => ({
                    ...current,
                    baseUrl: event.target.value,
                  }))
                }
                placeholder="http://127.0.0.1:1234"
              />
            </label>
            <label>
              <span className="field-label-row">
                <span>Endpoint</span>
                <HelpDialog title="Endpoint">
                  {inferenceHelp.endpoint}
                </HelpDialog>
              </span>
              <select
                value={config.endpoint}
                onChange={(event) =>
                  setConfig((current) => ({
                    ...current,
                    endpoint: event.target.value as EndpointType,
                  }))
                }
              >
                {endpointOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="field-label-row">
                <span>Model</span>
                <HelpDialog title="Model">{inferenceHelp.model}</HelpDialog>
              </span>
              <input
                list="model-list"
                value={config.model}
                onChange={(event) =>
                  setConfig((current) => ({
                    ...current,
                    model: event.target.value,
                  }))
                }
                placeholder="Choose or type model id"
              />
              <datalist id="model-list">
                {models.map((model) => (
                  <option key={model.id} value={model.id} />
                ))}
              </datalist>
            </label>
            <label>
              <span className="field-label-row">
                <span>API key</span>
                <HelpDialog title="API key">{inferenceHelp.apiKey}</HelpDialog>
              </span>
              <input
                type="password"
                value={config.apiKey}
                onChange={(event) =>
                  setConfig((current) => ({
                    ...current,
                    apiKey: event.target.value,
                  }))
                }
                placeholder="Optional"
              />
            </label>
            <label>
              <span className="field-label-row">
                <span>Timeout ms</span>
                <HelpDialog title="Timeout ms">
                  {inferenceHelp.timeoutMs}
                </HelpDialog>
              </span>
              <input
                type="number"
                value={config.timeoutMs}
                onChange={(event) =>
                  setConfig((current) => ({
                    ...current,
                    timeoutMs: clampNumber(
                      Number(event.target.value),
                      current.timeoutMs,
                      1000,
                    ),
                  }))
                }
              />
            </label>
            <label>
              <span className="field-label-row">
                <span>Temperature</span>
                <HelpDialog title="Temperature">
                  {inferenceHelp.temperature}
                </HelpDialog>
              </span>
              <input
                type="number"
                step="0.1"
                min="0"
                max="2"
                value={config.temperature}
                onChange={(event) =>
                  setConfig((current) => ({
                    ...current,
                    temperature: clampNumber(
                      Number(event.target.value),
                      current.temperature,
                    ),
                  }))
                }
              />
            </label>
            <label>
              <span className="field-label-row">
                <span>Max output tokens</span>
                <HelpDialog title="Max output tokens">
                  {inferenceHelp.maxOutputTokens}
                </HelpDialog>
              </span>
              <input
                type="number"
                min="1"
                value={config.maxOutputTokens}
                onChange={(event) =>
                  setConfig((current) => ({
                    ...current,
                    maxOutputTokens: clampNumber(
                      Number(event.target.value),
                      current.maxOutputTokens,
                      1,
                    ),
                  }))
                }
              />
            </label>
            <label>
              <span className="field-label-row">
                <span>Reasoning effort</span>
                <HelpDialog title="Reasoning effort">
                  {inferenceHelp.reasoningEffort}
                </HelpDialog>
              </span>
              <select
                value={config.reasoningEffort}
                onChange={(event) =>
                  setConfig((current) => ({
                    ...current,
                    reasoningEffort: event.target
                      .value as InferenceConfig["reasoningEffort"],
                  }))
                }
              >
                <option value="off">off</option>
                <option value="none">none</option>
                <option value="minimal">minimal</option>
                <option value="on">on</option>
                <option value="low">low</option>
                <option value="medium">medium</option>
                <option value="high">high</option>
                <option value="xhigh">xhigh</option>
              </select>
            </label>
            <label>
              <span className="field-label-row">
                <span>Retries per row</span>
                <HelpDialog title="Retries per row">
                  {inferenceHelp.maxRetries}
                </HelpDialog>
              </span>
              <input
                type="number"
                min="0"
                max="10"
                value={config.maxRetries}
                onChange={(event) =>
                  setConfig((current) => ({
                    ...current,
                    maxRetries: clampNumber(
                      Number(event.target.value),
                      current.maxRetries,
                    ),
                  }))
                }
              />
            </label>
          </div>

          <div className="run-control-row">
            <label className="checkbox-item compact-row">
              <input
                type="checkbox"
                checked={config.stopOnError}
                onChange={(event) =>
                  setConfig((current) => ({
                    ...current,
                    stopOnError: event.target.checked,
                  }))
                }
              />
              <span className="field-label-row">
                <span>Stop entire run on first row error</span>
                <HelpDialog title="Stop on first error">
                  {inferenceHelp.stopOnError}
                </HelpDialog>
              </span>
            </label>

            <div className="checkbox-item compact-row row-limit-control">
              <label className="compact-row">
                <input
                  type="checkbox"
                  checked={config.limitRows}
                  onChange={(event) =>
                    setConfig((current) => ({
                      ...current,
                      limitRows: event.target.checked,
                    }))
                  }
                />
                <span className="field-label-row">
                  <span>Run first</span>
                  <HelpDialog title="Limit rows">
                    {inferenceHelp.limitRows}
                  </HelpDialog>
                </span>
              </label>
              <input
                aria-label="Maximum rows to run"
                className="compact-number"
                type="number"
                min="1"
                value={config.rowLimit}
                onChange={(event) =>
                  setConfig((current) => ({
                    ...current,
                    rowLimit: clampNumber(
                      Number(event.target.value),
                      current.rowLimit,
                      1,
                    ),
                  }))
                }
              />
              <span>rows only</span>
            </div>
          </div>

          {modelsError ? (
            <div className="notice error">{modelsError}</div>
          ) : null}

          <div className="panel-header">
            <h2>System prompt</h2>
            <select
              value={systemPresetId}
              onChange={(event) => {
                const preset = SYSTEM_PROMPT_PRESETS.find(
                  (item) => item.id === event.target.value,
                );
                setSystemPresetId(event.target.value);
                if (preset) {
                  setSystemPrompt(preset.value);
                  applyPresetColumnHeadingSelectors(preset, selectableColumns);
                }
              }}
            >
              {SYSTEM_PROMPT_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                  {presetHasColumnHeadingSelectors(preset) ? " [columns]" : ""}
                </option>
              ))}
            </select>
          </div>
          {selectedSystemPresetColumnHeadingSelectors.length > 0 ? (
            <div className="notice warn">
              This preset includes spreadsheet column heading selectors:{" "}
              <code>
                {selectedSystemPresetColumnHeadingSelectors.join(", ")}
              </code>
              .
            </div>
          ) : null}
          <textarea
            value={systemPrompt}
            onChange={(event) => setSystemPrompt(event.target.value)}
            rows={5}
          />

          <div className="panel-header">
            <h2>Prompt template</h2>
            <select
              value={formatterPresetId}
              onChange={(event) => {
                const preset = FORMATTER_PRESETS.find(
                  (item) => item.id === event.target.value,
                );
                setFormatterPresetId(event.target.value);
                if (preset) setPromptTemplate(preset.template);
              }}
            >
              {FORMATTER_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>
          </div>
          <textarea
            value={promptTemplate}
            onChange={(event) => setPromptTemplate(event.target.value)}
            rows={5}
          />
          <div className="hint mono">
            Tokens available: {"{{selected_labelled}}"}, {"{{selected_joined}}"}
            , {"{{selected_json}}"}, {"{{all_labelled}}"}, {"{{all_json}}"},{" "}
            {"{{selected_columns}}"}, {"{{all_columns}}"},{" "}
            {"{{row.ColumnName}}"}.
          </div>
        </section>

        <section className="panel stack gap-10">
          <div className="panel-header">
            <h2>Run</h2>
            <div className="inline-actions">
              <button
                className="button primary"
                onClick={() => void handleStart()}
                type="button"
                disabled={processingState === "running"}
              >
                {processingState === "paused"
                  ? "Resume"
                  : processingState === "running"
                    ? "Running…"
                    : "Start"}
              </button>
              <button
                className="button secondary"
                onClick={handlePause}
                type="button"
                disabled={processingState !== "running"}
              >
                Pause
              </button>
              <button
                className="button secondary danger"
                onClick={handleCancel}
                type="button"
                disabled={
                  processingState !== "running" && processingState !== "paused"
                }
              >
                Cancel
              </button>
              <button
                className="button secondary"
                onClick={clearResponses}
                type="button"
                disabled={
                  rows.length === 0 ||
                  processingState === "running" ||
                  processingState === "paused"
                }
              >
                Clear output
              </button>
              <label className="inline-select">
                <span>Export</span>
                <select
                  value={exportFormat}
                  onChange={(event) =>
                    setExportFormat(event.target.value as SpreadsheetFormat)
                  }
                  disabled={rows.length === 0 || processingState === "running"}
                >
                  {spreadsheetFormatOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="button primary"
                onClick={downloadOutput}
                type="button"
                disabled={rows.length === 0 || processingState === "running"}
              >
                Download output
              </button>
            </div>
          </div>

          <div className="progress-block">
            <div className="progress-meta mono">
              <span>{processedPct}%</span>
              <span>
                {stats.processed} / {stats.total}
              </span>
              <span>remaining {remaining}</span>
              <span>
                current{" "}
                {stats.currentRowIndex != null
                  ? stats.currentRowIndex + 1
                  : "-"}
              </span>
            </div>
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{ width: `${processedPct}%` }}
              />
            </div>
          </div>

          {globalError ? (
            <div className="notice error">{globalError}</div>
          ) : null}

          <div className="stack gap-8">
            <div className="panel-header">
              <h2>Live row activity</h2>
              <span className="muted mono">
                row {activity.rowIndex != null ? activity.rowIndex + 1 : "-"}
              </span>
            </div>
            <div className="live-grid">
              <div>
                <div className="section-label">Prompt</div>
                <pre>{activity.prompt || "No active row."}</pre>
              </div>
              <div>
                <div className="section-label">Thinking</div>
                <pre>
                  {activity.thinking || "No reasoning output captured."}
                </pre>
              </div>
              <div>
                <div className="section-label">Response</div>
                <pre>{activity.response || "No response yet."}</pre>
              </div>
              <div>
                <div className="section-label">Error</div>
                <pre>{activity.error || "No current error."}</pre>
              </div>
            </div>
          </div>

          <div className="panel-header">
            <h2>Log</h2>
            <span className="muted mono">recent {logs.length}</span>
          </div>
          <div className="log-list">
            {logs.length === 0 ? (
              <div className="muted">No log entries yet.</div>
            ) : null}
            {logs.map((entry) => (
              <div key={entry.id} className={`log-item log-${entry.level}`}>
                <span className="mono">{entry.at}</span>
                <span>{entry.message}</span>
              </div>
            ))}
          </div>
        </section>
      </main>

      <section className="panel preview-panel stack gap-10">
        <div className="panel-header">
          <h2>Preview</h2>
          <div className="inline-actions">
            <span className="muted mono">
              showing all {previewRows.length} row
              {previewRows.length === 1 ? "" : "s"}
            </span>
            <label className="checkbox-item">
              <input
                type="checkbox"
                checked={displaySelectedOnly}
                onChange={() => setDisplaySelectedOnly((v) => !v)}
              />
              <span>Display selected columns only</span>
            </label>
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                {displayedHeaders.map((header) => (
                  <th
                    key={header}
                    className={header === "response" ? "response-header" : ""}
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {previewRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={displayedHeaders.length + 1}
                    className="empty-cell"
                  >
                    Load a spreadsheet to preview data.
                  </td>
                </tr>
              ) : null}
              {previewRows.map((row, rowIndex) => (
                <tr
                  key={`row-${rowIndex}`}
                  ref={rowIndex === 0 ? firstPreviewRowRef : undefined}
                >
                  <td className="mono">{rowIndex + 1}</td>
                  {(() => {
                    const isRowGenerating =
                      (processingState === "running" &&
                        stats.currentRowIndex === rowIndex) ||
                      refreshingRowIndex === rowIndex;

                    return displayedHeaders.map((header) => (
                      <td
                        key={`${rowIndex}-${header}`}
                        className={header === "response" ? "response-cell" : ""}
                      >
                        {header === "response" ? (
                          <div
                            className={`response-cell-content ${isRowGenerating ? "is-generating" : ""}`}
                          >
                            {isRowGenerating && !row[header] ? (
                              <div
                                className="response-cell-spacer"
                                aria-hidden="true"
                              />
                            ) : null}
                            <div
                              className={`response-text ${isRowGenerating ? "is-hidden" : ""}`}
                            >
                              {row[header] ?? ""}
                            </div>
                            {isRowGenerating ? (
                              <div
                                className="response-progress"
                                aria-hidden="true"
                              >
                                <span />
                              </div>
                            ) : null}
                            <button
                              type="button"
                              className="response-refresh-button"
                              title={`Regenerate response for row ${rowIndex + 1}`}
                              aria-label={`Regenerate response for row ${rowIndex + 1}`}
                              onClick={() => void handleRegenerateRow(rowIndex)}
                              disabled={
                                refreshingRowIndex === rowIndex ||
                                processingState === "running" ||
                                processingState === "paused"
                              }
                            >
                              <svg
                                viewBox="0 0 24 24"
                                aria-hidden="true"
                                focusable="false"
                              >
                                <path d="M17.65 6.35A7.95 7.95 0 0 0 12 4V1L7 6l5 5V7a5 5 0 1 1-4.9 6h-2.02A7 7 0 1 0 17.65 6.35Z" />
                              </svg>
                            </button>
                          </div>
                        ) : (
                          <div className="cell-value">{row[header] ?? ""}</div>
                        )}
                      </td>
                    ));
                  })()}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <footer className="app-footer" aria-label="Application footer">
        <div className="footer-copy">
          <strong>Disclaimer</strong>
          <p className="disclaimer">
            Distributed under the MIT License. This application is provided
            &quot;as is&quot;, without warranty of any kind, express or implied,
            including but not limited to the warranties of merchantability,
            fitness for a particular purpose, and non-infringement. In no event
            shall the authors or copyright holders be liable for any claim,
            damages, or other liability, whether in an action of contract, tort,
            or otherwise, arising from, out of, or in connection with the
            software or the use or other dealings in the software.
          </p>
        </div>
        <a
          className="footer-link"
          href={GITHUB_URL}
          target="_blank"
          rel="noreferrer"
          aria-label="Open the project&spos;s GitHub page"
        >
          View on GitHub
        </a>
      </footer>
    </div>
  );
}
