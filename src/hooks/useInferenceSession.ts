import { useCallback, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  exportSpreadsheet,
  stripSpreadsheetExtension,
  type SpreadsheetFormat,
} from "../lib/csv";
import { fetchModels, inferSingleRow, streamInfer } from "../lib/llm";
import { renderPromptTemplate } from "../lib/template";
import {
  DEFAULT_SYSTEM_PROMPT,
  DEFAULT_SYSTEM_PROMPT_PRESET,
  FORMATTER_PRESETS,
  SYSTEM_PROMPT_PRESETS,
} from "../data/presets";
import type {
  CsvRow,
  CurrentActivity,
  EndpointType,
  InferenceConfig,
  ImageAsset,
  ModelInfo,
  ProcessLog,
  ProcessingState,
  ProcessingStats,
  PromptPreset,
  RowResult,
} from "../types";

type SpreadsheetBindings = {
  rows: CsvRow[];
  setRows: Dispatch<SetStateAction<CsvRow[]>>;
  headers: string[];
  selectedColumns: string[];
  setSelectedColumns: Dispatch<SetStateAction<string[]>>;
  fileName: string;
  exportFormat: SpreadsheetFormat;
  imageAssets: ImageAsset[];
  onFreshRunStart?: () => void;
};

export type InferenceSession = {
  config: InferenceConfig;
  setConfig: Dispatch<SetStateAction<InferenceConfig>>;
  models: ModelInfo[];
  modelsLoading: boolean;
  modelsError: string;
  systemPrompt: string;
  setSystemPrompt: Dispatch<SetStateAction<string>>;
  promptTemplate: string;
  setPromptTemplate: Dispatch<SetStateAction<string>>;
  systemPresetId: string;
  setSystemPresetId: Dispatch<SetStateAction<string>>;
  formatterPresetId: string;
  setFormatterPresetId: Dispatch<SetStateAction<string>>;
  selectedSystemPreset: PromptPreset | undefined;
  processingState: ProcessingState;
  stats: ProcessingStats;
  tokenStats: {
    totalPromptTokens: number;
    totalCompletionTokens: number;
    totalTokens: number;
    totalCachedTokens: number;
    totalBytesIn: number;
    totalBytesOut: number;
    perRowTokens: number[];
    tokensAvailable: boolean;
    totalDurationMs?: number;
    perRowDurations?: number[];
  };
  activity: CurrentActivity;
  logs: ProcessLog[];
  globalError: string;
  refreshingRowIndex: number | null;
  theme: "dark" | "light";
  toggleTheme: () => void;
  addLog: (message: string, level?: ProcessLog["level"]) => void;
  applyEnvDefaults: () => void;
  refreshModels: () => Promise<void>;
  applyPresetColumnHeadingSelectors: (
    preset: PromptPreset,
    availableColumns: string[],
  ) => boolean;
  resetRunState: (totalRows?: number) => void;
  clearResponses: () => void;
  handleStart: () => Promise<void>;
  handleRegenerateRow: (rowIndex: number) => Promise<void>;
  handlePause: () => void;
  handleCancel: () => void;
  downloadOutput: () => void;
};

const ENV_DEFAULTS = {
  baseUrl: import.meta.env.VITE_LLM_BASE_URL || "http://127.0.0.1:1234",
  endpoint:
    (import.meta.env.VITE_LLM_ENDPOINT as EndpointType | undefined) ||
    "responses",
  model: import.meta.env.VITE_LLM_MODEL || "",
  timeoutMs: Number(import.meta.env.VITE_LLM_TIMEOUT_MS || 120000),
};

const DEFAULT_TEMPLATE =
  FORMATTER_PRESETS[0]?.template ?? "{{selected_labelled}}";
const RECENT_LOG_LIMIT = 300;
const DEFAULT_RUN_ROW_LIMIT = 10;

const createInitialConfig = (): InferenceConfig => ({
  baseUrl: ENV_DEFAULTS.baseUrl,
  // Secrets are entered at runtime and never sourced from Vite's public env.
  apiKey: "",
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
const getColumnHeadingSelectors = (preset: PromptPreset | undefined) =>
  preset?.columnHeadingSelectors
    ?.map((selector) => selector.trim())
    .filter(Boolean) ?? [];

export function useInferenceSession({
  rows,
  setRows,
  headers,
  selectedColumns,
  setSelectedColumns,
  fileName,
  exportFormat,
  imageAssets,
  onFreshRunStart,
}: SpreadsheetBindings): InferenceSession {
  const [config, setConfig] = useState<InferenceConfig>(createInitialConfig);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState("");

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
  const [tokenStats, setTokenStats] = useState({
    totalPromptTokens: 0,
    totalCompletionTokens: 0,
    totalTokens: 0,
    totalCachedTokens: 0,
    totalBytesIn: 0,
    totalBytesOut: 0,
    perRowTokens: [] as number[],
    tokensAvailable: false,
    totalDurationMs: 0,
    perRowDurations: [] as number[],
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
      return "dark";
    } catch {
      return "dark";
    }
  });

  const shouldPauseRef = useRef(false);
  const shouldCancelRef = useRef(false);
  const runningRef = useRef(false);
  const operationIdRef = useRef(0);
  const activeRequestRef = useRef<AbortController | null>(null);
  const modelRequestRef = useRef<AbortController | null>(null);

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

  const selectedSystemPreset = useMemo(
    () => SYSTEM_PROMPT_PRESETS.find((item) => item.id === systemPresetId),
    [systemPresetId],
  );

  const toggleTheme = useCallback(() => {
    setTheme((current) => (current === "dark" ? "light" : "dark"));
  }, []);

  const applyEnvDefaults = useCallback(() => {
    setConfig((current) => ({
      ...current,
      baseUrl: ENV_DEFAULTS.baseUrl,
      endpoint: ENV_DEFAULTS.endpoint,
      model: ENV_DEFAULTS.model,
      timeoutMs: ENV_DEFAULTS.timeoutMs,
    }));
    addLog(
      "Loaded inference defaults from Vite environment variables.",
      "success",
    );
  }, [addLog]);

  const refreshModels = useCallback(async () => {
    modelRequestRef.current?.abort();
    const requestController = new AbortController();
    modelRequestRef.current = requestController;
    setModelsLoading(true);
    setModelsError("");

    try {
      const foundModels = await fetchModels(
        config.baseUrl,
        config.apiKey,
        config.timeoutMs,
        requestController.signal,
      );
      if (modelRequestRef.current !== requestController) return;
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
      if (requestController.signal.aborted) return;
      const message =
        error instanceof Error ? error.message : "Unknown model fetch error.";
      setModelsError(message);
      addLog(message, "error");
    } finally {
      if (modelRequestRef.current === requestController) {
        modelRequestRef.current = null;
        setModelsLoading(false);
      }
    }
  }, [addLog, config.apiKey, config.baseUrl, config.timeoutMs]);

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
    [addLog, setSelectedColumns],
  );

  const resetRunState = useCallback((totalRows = 0) => {
    // Invalidate every async callback before replacing spreadsheet state.
    operationIdRef.current += 1;
    activeRequestRef.current?.abort();
    activeRequestRef.current = null;
    shouldPauseRef.current = false;
    shouldCancelRef.current = false;
    runningRef.current = false;
    setProcessingState("idle");
    setStats({
      processed: 0,
      success: 0,
      failed: 0,
      total: totalRows,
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
    setActivity(createInitialActivity());
    setGlobalError("");
    setRefreshingRowIndex(null);
  }, []);

  const inferRowResponse = useCallback(
    async (
      rowIndex: number,
      row: CsvRow,
      operationId: number,
      signal: AbortSignal,
      rowCount?: number,
    ) => {
      const prompt = renderPromptTemplate(promptTemplate, row, selectedColumns);
      const image = imageAssets[rowIndex];
      const rowLabel = rowCount
        ? `${rowIndex + 1}/${rowCount}`
        : `${rowIndex + 1}`;
      const originalResponse = row.response ?? "";
      const operationIsActive = () => operationIdRef.current === operationId;

      if (!operationIsActive() || signal.aborted) {
        throw new DOMException("Operation cancelled.", "AbortError");
      }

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
                result = await streamInfer(
                  config,
                  systemPrompt,
                  prompt,
                  (_delta, full) => {
                    if (!operationIsActive()) return;
                    // Keep partial output out of the full spreadsheet array so
                    // streaming work remains independent of spreadsheet size.
                    setActivity((current) => ({
                      ...current,
                      response: full,
                    }));
                  },
                  signal,
                  image,
                );
              } catch (err) {
                if (signal.aborted || !operationIsActive()) throw err;
                addLog(
                  `Row ${rowLabel}: streaming failed, falling back: ${err instanceof Error ? err.message : String(err)}`,
                  "warn",
                );
              }
            }

            if (!result) {
              result = await inferSingleRow(
                config,
                systemPrompt,
                prompt,
                signal,
                image,
              );
            }

            if (!operationIsActive() || signal.aborted) {
              throw new DOMException("Operation cancelled.", "AbortError");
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
            if (signal.aborted || !operationIsActive()) throw error;
            lastError =
              error instanceof Error ? error.message : "Unknown inference error.";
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

        // If every attempt fails, restore the previous visible value for targeted refreshes.
        if (operationIsActive()) {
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
        }

        throw new Error(lastError || "Unknown inference error.");
      } finally {
        if (operationIsActive()) {
          setRefreshingRowIndex((current) =>
            current === rowIndex ? null : current,
          );
        }
      }
    },
    [addLog, config, imageAssets, promptTemplate, selectedColumns, setRows, systemPrompt],
  );

  const clearResponses = useCallback(() => {
    setRows((current) => current.map((row) => ({ ...row, response: "" })));
    setLogs([]);
    resetRunState(rows.length);
  }, [resetRunState, rows.length, setRows]);

  const validateBeforeRun = useCallback(() => {
    if (rows.length === 0)
      return "Load a spreadsheet or images before starting processing.";
    if (selectedColumns.length === 0) return "Select at least one input column.";
    if (imageAssets.length > 0 && config.endpoint === "completions") {
      return "Image inference requires the Responses or Chat Completions endpoint.";
    }
    if (!config.baseUrl.trim()) return "Base URL is required.";
    if (!promptTemplate.trim()) return "Prompt template cannot be empty.";
    return "";
  }, [
    config.baseUrl,
    config.endpoint,
    imageAssets.length,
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

      if (runningRef.current) return;

      const rowsToProcess = config.limitRows
        ? Math.min(runRows.length, Math.max(1, Math.floor(config.rowLimit)))
        : runRows.length;
      shouldPauseRef.current = false;
      shouldCancelRef.current = false;
      const operationId = operationIdRef.current + 1;
      operationIdRef.current = operationId;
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
        if (operationIdRef.current !== operationId) return;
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
        const requestController = new AbortController();
        activeRequestRef.current = requestController;

        try {
          const result = await inferRowResponse(
            rowIndex,
            row,
            operationId,
            requestController.signal,
            rowsToProcess,
          );
          if (operationIdRef.current !== operationId) return;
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
              result.tokens?.output_tokens ?? result.tokens?.completion_tokens ?? 0;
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
          if (
            operationIdRef.current !== operationId ||
            requestController.signal.aborted
          ) {
            return;
          }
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
        } finally {
          if (activeRequestRef.current === requestController) {
            activeRequestRef.current = null;
          }
        }
      }

      if (operationIdRef.current !== operationId) return;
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
      inferRowResponse,
      rows,
      validateBeforeRun,
    ],
  );

  const handleStart = useCallback(async () => {
    if (runningRef.current || processingState === "running") return;
    if (processingState === "paused") {
      shouldPauseRef.current = false;
      setProcessingState("running");
      addLog("Resumed processing.", "info");
      return;
    }

    const validationError = validateBeforeRun();
    if (validationError) {
      setGlobalError(validationError);
      addLog(validationError, "error");
      return;
    }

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
      "Starting a fresh run clears prior response values so the preview reflects the current pass.",
      "info",
    );
    onFreshRunStart?.();
    await processRows(clearedRows);
  }, [
    addLog,
    onFreshRunStart,
    processRows,
    processingState,
    rows,
    setRows,
    validateBeforeRun,
  ]);

  const handleRegenerateRow = useCallback(
    async (rowIndex: number) => {
      if (
        processingState === "running" ||
        processingState === "paused" ||
        refreshingRowIndex !== null
      ) {
        addLog(
          "Finish the current run before regenerating a single row.",
          "warn",
        );
        return;
      }

      const row = rows[rowIndex];
      if (!row) return;
      const operationId = operationIdRef.current + 1;
      operationIdRef.current = operationId;
      activeRequestRef.current?.abort();
      const requestController = new AbortController();
      activeRequestRef.current = requestController;

      try {
        await inferRowResponse(
          rowIndex,
          row,
          operationId,
          requestController.signal,
        );
      } catch (error) {
        if (requestController.signal.aborted) return;
        const message =
          error instanceof Error ? error.message : "Unknown inference error.";
        addLog(`Row ${rowIndex + 1}: failed. ${message}`, "error");
        setGlobalError(message);
      } finally {
        if (activeRequestRef.current === requestController) {
          activeRequestRef.current = null;
        }
      }
    },
    [addLog, inferRowResponse, processingState, refreshingRowIndex, rows],
  );

  const handlePause = useCallback(() => {
    if (processingState !== "running") return;
    shouldPauseRef.current = true;
    addLog("Pause requested. Current row will finish first.", "warn");
  }, [addLog, processingState]);

  const handleCancel = useCallback(() => {
    if (processingState !== "running" && processingState !== "paused") return;
    operationIdRef.current += 1;
    activeRequestRef.current?.abort();
    activeRequestRef.current = null;
    shouldCancelRef.current = true;
    shouldPauseRef.current = false;
    runningRef.current = false;
    setProcessingState("cancelled");
    setStats((current) => ({ ...current, currentRowIndex: null }));
    setActivity((current) => ({
      ...current,
      rowIndex: null,
      error: "Cancelled by user.",
    }));
    setRefreshingRowIndex(null);
    addLog(
      "Processing cancelled and the active request was aborted.",
      "warn",
    );
  }, [addLog, processingState]);

  const downloadOutput = useCallback(async () => {
    if (rows.length === 0 || headers.length === 0) return;
    const exported = await exportSpreadsheet(headers, rows, exportFormat);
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

  return {
    config,
    setConfig,
    models,
    modelsLoading,
    modelsError,
    systemPrompt,
    setSystemPrompt,
    promptTemplate,
    setPromptTemplate,
    systemPresetId,
    setSystemPresetId,
    formatterPresetId,
    setFormatterPresetId,
    selectedSystemPreset,
    processingState,
    stats,
    tokenStats,
    activity,
    logs,
    globalError,
    refreshingRowIndex,
    theme,
    toggleTheme,
    addLog,
    applyEnvDefaults,
    refreshModels,
    applyPresetColumnHeadingSelectors,
    resetRunState,
    clearResponses,
    handleStart,
    handleRegenerateRow,
    handlePause,
    handleCancel,
    downloadOutput,
  };
}
