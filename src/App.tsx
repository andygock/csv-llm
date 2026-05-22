import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  exportSpreadsheet,
  parseSpreadsheetFile,
  stripSpreadsheetExtension,
  type SpreadsheetFormat,
} from "./lib/csv";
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
import styles from "./App.module.css";
import { AppFooter } from "./components/AppFooter";
import { AppHeader } from "./components/AppHeader";
import { InferencePanel } from "./components/InferencePanel";
import { InputPanel } from "./components/InputPanel";
import { PreviewPanel } from "./components/PreviewPanel";
import { StatsPanel } from "./components/StatsPanel";
import { RunPanel } from "./components/RunPanel";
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
const APP_TITLE = "CSV LLM Processor";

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

  const selectableColumns = useMemo(
    () => headers.filter((header) => header !== "response"),
    [headers],
  );

  const remaining = Math.max(stats.total - stats.processed, 0);

  return (
    <div className={styles.shell}>
      <AppHeader
        processingState={processingState}
        stats={stats}
        remaining={remaining}
        theme={theme}
        onToggleTheme={() =>
          setTheme((current) => (current === "dark" ? "light" : "dark"))
        }
      />

      <main className={styles.layoutGrid}>
        <div className={styles.leftColumn}>
          <InputPanel
            fileName={fileName}
            inputFormat={inputFormat}
            selectedColumns={selectedColumns}
            selectableColumns={selectableColumns}
            spreadsheetWarnings={spreadsheetWarnings}
            responseColumnExists={headers.includes("response")}
            onFileSelected={handleParsedSpreadsheet}
            onSelectAllColumns={() => setSelectedColumns(selectableColumns)}
            onClearSelectedColumns={() => setSelectedColumns([])}
            onToggleColumn={toggleSelectedColumn}
          />

          <StatsPanel tokenStats={tokenStats} />
        </div>

        <InferencePanel
          config={config}
          setConfig={setConfig}
          models={models}
          modelsLoading={modelsLoading}
          modelsError={modelsError}
          systemPrompt={systemPrompt}
          setSystemPrompt={setSystemPrompt}
          promptTemplate={promptTemplate}
          setPromptTemplate={setPromptTemplate}
          systemPresetId={systemPresetId}
          setSystemPresetId={setSystemPresetId}
          formatterPresetId={formatterPresetId}
          setFormatterPresetId={setFormatterPresetId}
          selectableColumns={selectableColumns}
          onApplyPresetColumnHeadingSelectors={
            applyPresetColumnHeadingSelectors
          }
          onApplyEnvDefaults={applyEnvDefaults}
          onRefreshModels={() => void refreshModels()}
        />

        <RunPanel
          processingState={processingState}
          stats={stats}
          activity={activity}
          logs={logs}
          globalError={globalError}
          rowsLength={rows.length}
          exportFormat={exportFormat}
          setExportFormat={setExportFormat}
          onStart={() => void handleStart()}
          onPause={handlePause}
          onCancel={handleCancel}
          onClearResponses={clearResponses}
          onDownloadOutput={downloadOutput}
        />
      </main>

      <PreviewPanel
        previewRows={previewRows}
        displayedHeaders={displayedHeaders}
        displaySelectedOnly={displaySelectedOnly}
        setDisplaySelectedOnly={setDisplaySelectedOnly}
        processingState={processingState}
        currentRowIndex={stats.currentRowIndex}
        refreshingRowIndex={refreshingRowIndex}
        onRegenerateRow={handleRegenerateRow}
        firstPreviewRowRef={firstPreviewRowRef}
      />

      <AppFooter />
    </div>
  );
}
