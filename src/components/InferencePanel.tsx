import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type Dispatch,
  type DragEvent,
  type SetStateAction,
} from "react";
import { HelpDialog } from "./HelpDialog";
import type {
  EndpointType,
  InferenceConfig,
  ModelInfo,
  PromptPreset,
} from "../types";
import { FORMATTER_PRESETS, SYSTEM_PROMPT_PRESETS } from "../data/presets";
import {
  isPromptBundleError,
  parsePromptBundleFile,
  serializePromptBundle,
} from "../lib/promptSession";
import styles from "./InferencePanel.module.css";

const endpointOptions: EndpointType[] = [
  "responses",
  "chat/completions",
  "completions",
];

const BASE_URL_PRESETS = [
  "http://127.0.0.1:1234",
  "http://127.0.0.1:11434",
] as const;
const CUSTOM_BASE_URLS_STORAGE_KEY = "csv-llm.custom-base-urls";

const isValidBaseUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

const loadCustomBaseUrls = () => {
  try {
    const savedValue = window.localStorage.getItem(
      CUSTOM_BASE_URLS_STORAGE_KEY,
    );
    const parsedValue: unknown = savedValue ? JSON.parse(savedValue) : [];

    if (!Array.isArray(parsedValue)) return [];

    return [
      ...new Set(
        parsedValue.filter(
          (value): value is string =>
            typeof value === "string" &&
            isValidBaseUrl(value) &&
            !BASE_URL_PRESETS.includes(
              value as (typeof BASE_URL_PRESETS)[number],
            ),
        ),
      ),
    ];
  } catch {
    // Storage can be unavailable or contain stale data; presets still remain usable.
    return [];
  }
};

type BaseUrlComboboxProps = {
  value: string;
  onChange: (value: string) => void;
};

function BaseUrlCombobox({ value, onChange }: BaseUrlComboboxProps) {
  const [customUrls, setCustomUrls] = useState<string[]>(loadCustomBaseUrls);
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const trimmedValue = value.trim();
  const canSaveCurrent =
    isValidBaseUrl(trimmedValue) &&
    !BASE_URL_PRESETS.includes(
      trimmedValue as (typeof BASE_URL_PRESETS)[number],
    ) &&
    !customUrls.includes(trimmedValue);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        CUSTOM_BASE_URLS_STORAGE_KEY,
        JSON.stringify(customUrls),
      );
    } catch {
      // A storage failure should not prevent the URL field from being edited.
    }
  }, [customUrls]);

  const saveCurrentUrl = () => {
    if (!canSaveCurrent) return;
    onChange(trimmedValue);
    setCustomUrls((current) => [...current, trimmedValue]);
  };

  const selectUrl = (url: string) => {
    onChange(url);
    setIsOpen(false);
  };

  const deleteCustomUrl = (url: string) => {
    setCustomUrls((current) => current.filter((item) => item !== url));
  };

  return (
    <div
      className={styles.baseUrlCombobox}
      ref={rootRef}
      onBlur={(event) => {
        if (!rootRef.current?.contains(event.relatedTarget)) {
          saveCurrentUrl();
          setIsOpen(false);
        }
      }}
    >
      <div className={styles.baseUrlControl}>
        <input
          id="inference-base-url"
          role="combobox"
          aria-autocomplete="list"
          aria-controls="base-url-options"
          aria-expanded={isOpen}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onFocus={() => setIsOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              saveCurrentUrl();
              setIsOpen(true);
            } else if (event.key === "Escape") {
              setIsOpen(false);
              event.currentTarget.blur();
            }
          }}
          placeholder="Choose or enter a base URL"
        />
        <button
          className={styles.baseUrlToggle}
          type="button"
          aria-label="Toggle base URL presets"
          aria-expanded={isOpen}
          onClick={() => setIsOpen((current) => !current)}
        >
          <span aria-hidden="true">▾</span>
        </button>
      </div>

      {isOpen ? (
        <div
          id="base-url-options"
          className={styles.baseUrlMenu}
          role="listbox"
          aria-label="Base URL presets"
        >
          <div className={styles.baseUrlSectionLabel}>Presets</div>
          {BASE_URL_PRESETS.map((url) => (
            <button
              className={styles.baseUrlOption}
              type="button"
              role="option"
              aria-selected={value === url}
              key={url}
              title={url}
              onClick={() => selectUrl(url)}
            >
              {url}
            </button>
          ))}

          {customUrls.length > 0 ? (
            <>
              <div className={styles.baseUrlSectionLabel}>Saved by you</div>
              {customUrls.map((url) => (
                <div className={styles.customBaseUrlOption} key={url}>
                  <button
                    className={styles.baseUrlOption}
                    type="button"
                    role="option"
                    aria-selected={value === url}
                    title={url}
                    onClick={() => selectUrl(url)}
                  >
                    {url}
                  </button>
                  <button
                    className={styles.deleteBaseUrl}
                    type="button"
                    aria-label={`Delete saved base URL ${url}`}
                    title="Delete saved URL"
                    onClick={() => deleteCustomUrl(url)}
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                </div>
              ))}
            </>
          ) : null}

          {canSaveCurrent ? (
            <button
              className={styles.saveBaseUrl}
              type="button"
              onClick={saveCurrentUrl}
            >
              Save current URL
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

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
        and structured outputs.
      </p>
      <p>
        <strong>Chat Completions</strong> is the older message-based API. Use it
        when your server expects a <code>messages</code> array or when you are
        maintaining an existing integration.
      </p>
      <p>
        <strong>Completions</strong> is the legacy prompt-based API. It sends a
        single freeform <code>prompt</code> string instead of chat messages and
        is mainly kept for older instruct-style models.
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

const getColumnHeadingSelectors = (preset: PromptPreset | undefined) =>
  preset?.columnHeadingSelectors
    ?.map((selector) => selector.trim())
    .filter(Boolean) ?? [];

const presetHasColumnHeadingSelectors = (preset: PromptPreset) =>
  getColumnHeadingSelectors(preset).length > 0;

type InferencePanelProps = {
  config: InferenceConfig;
  setConfig: Dispatch<SetStateAction<InferenceConfig>>;
  models: ModelInfo[];
  modelsLoading: boolean;
  modelsError: string;
  selectedColumns: string[];
  setSelectedColumns: Dispatch<SetStateAction<string[]>>;
  systemPrompt: string;
  setSystemPrompt: Dispatch<SetStateAction<string>>;
  promptTemplate: string;
  setPromptTemplate: Dispatch<SetStateAction<string>>;
  systemPresetId: string;
  setSystemPresetId: Dispatch<SetStateAction<string>>;
  formatterPresetId: string;
  setFormatterPresetId: Dispatch<SetStateAction<string>>;
  selectableColumns: string[];
  onApplyPresetColumnHeadingSelectors: (
    preset: PromptPreset,
    availableColumns: string[],
  ) => boolean;
  onApplyEnvDefaults: () => void;
  onRefreshModels: () => void;
};

const clampNumber = (value: number, fallback: number, min = 0) =>
  Number.isFinite(value) && value >= min ? value : fallback;

export function InferencePanel({
  config,
  setConfig,
  models,
  modelsLoading,
  modelsError,
  selectedColumns,
  setSelectedColumns,
  systemPrompt,
  setSystemPrompt,
  promptTemplate,
  setPromptTemplate,
  systemPresetId,
  setSystemPresetId,
  formatterPresetId,
  setFormatterPresetId,
  selectableColumns,
  onApplyPresetColumnHeadingSelectors,
  onApplyEnvDefaults,
  onRefreshModels,
}: InferencePanelProps) {
  const promptBundleInputRef = useRef<HTMLInputElement | null>(null);
  const [promptBundleMessage, setPromptBundleMessage] = useState<{
    kind: "info" | "warn" | "error";
    title: string;
    details: string[];
  } | null>(null);
  const [promptDropTarget, setPromptDropTarget] = useState<
    "system" | "template" | null
  >(null);
  const [promptBundleBusy, setPromptBundleBusy] = useState(false);

  const selectedSystemPreset = useMemo(
    () => SYSTEM_PROMPT_PRESETS.find((item) => item.id === systemPresetId),
    [systemPresetId],
  );
  const selectedSystemPresetColumnHeadingSelectors = useMemo(
    () => getColumnHeadingSelectors(selectedSystemPreset),
    [selectedSystemPreset],
  );

  const showPromptBundleMessage = (
    kind: "info" | "warn" | "error",
    title: string,
    details: string[] = [],
  ) => {
    setPromptBundleMessage({ kind, title, details });
  };

  const loadPromptBundleFile = async (file: File) => {
    setPromptBundleBusy(true);

    try {
      const result = await parsePromptBundleFile(file);

      if (isPromptBundleError(result)) {
        showPromptBundleMessage("error", result.title, result.details);
        return;
      }

      if (result.config) {
        // A loaded base URL must never inherit credentials from the prior endpoint.
        setConfig((current) => ({
          ...current,
          ...result.config,
          apiKey: "",
        }));
      }

      setSystemPrompt(result.systemPrompt);
      setPromptTemplate(result.promptTemplate);

      if (result.systemPresetId !== undefined) {
        setSystemPresetId(result.systemPresetId);
      }
      if (result.formatterPresetId !== undefined) {
        setFormatterPresetId(result.formatterPresetId);
      }

      const summary = [
        `Loaded inference session from "${file.name}".`,
        `schemaVersion: ${result.schemaVersion}.`,
      ];

      const warnings = [...result.warnings];
      if (result.selectedColumns !== undefined) {
        const sanitizedColumns = result.selectedColumns
          .map((column) => column.trim())
          .filter(Boolean);
        const nextSelectedColumns =
          selectableColumns.length > 0
            ? sanitizedColumns.filter((column) =>
                selectableColumns.includes(column),
              )
            : sanitizedColumns;

        setSelectedColumns(nextSelectedColumns);

        if (selectableColumns.length > 0) {
          const missingColumns = sanitizedColumns.filter(
            (column) => !selectableColumns.includes(column),
          );
          if (missingColumns.length > 0) {
            warnings.push(
              `Some saved selectedColumns entries were not present in the current spreadsheet and were ignored: ${missingColumns.join(", ")}.`,
            );
          }
          if (nextSelectedColumns.length === 0 && sanitizedColumns.length > 0) {
            warnings.push(
              "None of the saved selectedColumns matched the current spreadsheet headers, so the selection is empty right now.",
            );
          }
        } else {
          warnings.push(
            "The bundle included selectedColumns, but no spreadsheet is currently loaded. The selection was stored in state and will be visible once a spreadsheet is loaded.",
          );
        }
      } else if (result.systemPresetId !== undefined) {
        const preset = SYSTEM_PROMPT_PRESETS.find(
          (item) => item.id === result.systemPresetId,
        );
        if (preset) {
          onApplyPresetColumnHeadingSelectors(preset, selectableColumns);
        }
      }

      if (warnings.length > 0) {
        showPromptBundleMessage(
          "warn",
          "Inference session loaded with compatibility warnings.",
          [...summary, ...warnings],
        );
      } else {
        showPromptBundleMessage(
          "info",
          "Inference session loaded successfully.",
          summary,
        );
      }
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unknown inference session error.";
      showPromptBundleMessage(
        "error",
        "Could not load the inference session.",
        [
          message,
          "The file was not applied. Check the file contents and try again.",
        ],
      );
    } finally {
      setPromptBundleBusy(false);
      setPromptDropTarget(null);
      if (promptBundleInputRef.current) {
        promptBundleInputRef.current.value = "";
      }
    }
  };

  const handlePromptBundleInput = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    await loadPromptBundleFile(file);
  };

  const handlePromptBundleDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();

    const file = event.dataTransfer.files?.[0];
    if (!file) {
      showPromptBundleMessage("error", "No file was dropped.", [
        "Drop a .json file that contains the inference session bundle.",
      ]);
      return;
    }

    await loadPromptBundleFile(file);
  };

  const handlePromptBundleDragEnter = (
    event: DragEvent<HTMLDivElement>,
    target: "system" | "template",
  ) => {
    event.preventDefault();
    event.stopPropagation();
    setPromptDropTarget(target);
  };

  const handlePromptBundleDragOver = (
    event: DragEvent<HTMLDivElement>,
    target: "system" | "template",
  ) => {
    event.preventDefault();
    event.stopPropagation();
    setPromptDropTarget(target);
  };

  const handlePromptBundleDragLeave = (
    event: DragEvent<HTMLDivElement>,
    target: "system" | "template",
  ) => {
    event.preventDefault();
    event.stopPropagation();
    setPromptDropTarget((current) => (current === target ? null : current));
  };

  const exportPromptBundle = () => {
    const bundle = serializePromptBundle(
      config,
      systemPrompt,
      promptTemplate,
      systemPresetId,
      formatterPresetId,
      selectedColumns,
    );
    const blob = new Blob([bundle], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "csv-llm-prompt-bundle.json";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    showPromptBundleMessage("info", "Inference session exported.", [
      "The JSON file includes the non-secret inference config, system prompt, prompt template, preset selections, and selected input columns.",
      "The API key is never written to session files and must be entered separately after loading.",
      "You can drag that file back onto either prompt editor later to restore the session.",
    ]);
  };

  return (
    <section className={styles.root}>
      <div className="panel-header">
        <h2>Inference</h2>
        <div className="inline-actions">
          <button
            className="button secondary"
            onClick={exportPromptBundle}
            type="button"
          >
            Save session
          </button>
          <button
            className="button secondary"
            onClick={() => promptBundleInputRef.current?.click()}
            type="button"
            disabled={promptBundleBusy}
          >
            {promptBundleBusy ? "Loading..." : "Load session"}
          </button>
          <button
            className="button secondary"
            onClick={onApplyEnvDefaults}
            type="button"
          >
            Use env
          </button>
          <button
            className="button secondary"
            onClick={onRefreshModels}
            type="button"
            disabled={modelsLoading}
          >
            {modelsLoading ? "Refreshing..." : "Refresh models"}
          </button>
        </div>
      </div>

      <div className="form-grid compact">
        <div className={styles.fieldGroup}>
          <span className="field-label-row">
            <label htmlFor="inference-base-url">Base URL</label>
            <HelpDialog title="Base URL">{inferenceHelp.baseUrl}</HelpDialog>
          </span>
          <BaseUrlCombobox
            value={config.baseUrl}
            onChange={(baseUrl) =>
              setConfig((current) => ({
                ...current,
                baseUrl,
              }))
            }
          />
        </div>
        <label>
          <span className="field-label-row">
            <span>Endpoint</span>
            <HelpDialog title="Endpoint">{inferenceHelp.endpoint}</HelpDialog>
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

      {modelsError ? <div className="notice error">{modelsError}</div> : null}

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
              onApplyPresetColumnHeadingSelectors(preset, selectableColumns);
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
        <div className={styles.noticeWarn}>
          This preset includes spreadsheet column heading selectors:{" "}
          <code>{selectedSystemPresetColumnHeadingSelectors.join(", ")}</code>.
        </div>
      ) : null}
      <div
        className={`${styles.promptEditorShell} ${promptDropTarget === "system" ? styles.promptEditorShellActive : ""}`}
        onDragEnter={(event) => handlePromptBundleDragEnter(event, "system")}
        onDragOver={(event) => handlePromptBundleDragOver(event, "system")}
        onDragLeave={(event) => handlePromptBundleDragLeave(event, "system")}
        onDrop={handlePromptBundleDrop}
      >
        <textarea
          value={systemPrompt}
          onChange={(event) => setSystemPrompt(event.target.value)}
          rows={5}
        />
        {/* <div className={styles.promptEditorHint}>
          Drop a JSON session bundle here to load the full inference state.
          Extra fields are ignored for compatibility with future exports.
        </div> */}
      </div>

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
      <div
        className={`${styles.promptEditorShell} ${promptDropTarget === "template" ? styles.promptEditorShellActive : ""}`}
        onDragEnter={(event) => handlePromptBundleDragEnter(event, "template")}
        onDragOver={(event) => handlePromptBundleDragOver(event, "template")}
        onDragLeave={(event) => handlePromptBundleDragLeave(event, "template")}
        onDrop={handlePromptBundleDrop}
      >
        <textarea
          value={promptTemplate}
          onChange={(event) => setPromptTemplate(event.target.value)}
          rows={5}
        />
        {/* <div className={styles.promptEditorHint}>
          Save and reload the full inference session together with the JSON bundle.
        </div> */}
      </div>
      <div className="hint mono">
        Tokens available: {"{{selected_labelled}}"}, {"{{selected_joined}}"},
        {"{{selected_json}}"}, {"{{all_labelled}}"}, {"{{all_json}}"},
        {"{{selected_columns}}"}, {"{{all_columns}}"}, {"{{row.ColumnName}}"}.
      </div>

      {promptBundleMessage ? (
        <div
          className={`notice ${promptBundleMessage.kind}`}
          aria-live="polite"
        >
          <strong>{promptBundleMessage.title}</strong>
          {promptBundleMessage.details.length > 0 ? (
            <ul>
              {promptBundleMessage.details.map((detail) => (
                <li key={detail}>{detail}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      <input
        ref={promptBundleInputRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={handlePromptBundleInput}
      />
    </section>
  );
}
