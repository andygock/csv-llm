import { useEffect, type Dispatch, type SetStateAction } from "react";
import type {
  CurrentActivity,
  ProcessingState,
  ProcessingStats,
  ProcessLog,
} from "../types";
import type { SpreadsheetFormat } from "../lib/csv";
import { spreadsheetFormatOptions } from "../lib/csv";
import styles from "./RunPanel.module.css";

type RunPanelProps = {
  processingState: ProcessingState;
  stats: ProcessingStats;
  activity: CurrentActivity;
  logs: ProcessLog[];
  globalError: string;
  rowsLength: number;
  exportFormat: SpreadsheetFormat;
  setExportFormat: Dispatch<SetStateAction<SpreadsheetFormat>>;
  onStart: () => void;
  onPause: () => void;
  onCancel: () => void;
  onClearResponses: () => void;
  onDownloadOutput: () => void;
};

export function RunPanel({
  processingState,
  stats,
  activity,
  logs,
  globalError,
  rowsLength,
  exportFormat,
  setExportFormat,
  onStart,
  onPause,
  onCancel,
  onClearResponses,
  onDownloadOutput,
}: RunPanelProps) {
  const processedPct =
    stats.total > 0 ? Math.round((stats.processed / stats.total) * 100) : 0;
  const remaining = Math.max(stats.total - stats.processed, 0);

  useEffect(() => {
    const handleKeyboardStart = (event: KeyboardEvent) => {
      // Match the Start button's enabled state so the shortcut cannot start a
      // second run, while still allowing it to resume a paused run.
      if (
        event.ctrlKey &&
        event.key === "Enter" &&
        processingState !== "running"
      ) {
        event.preventDefault();
        onStart();
      }
    };

    window.addEventListener("keydown", handleKeyboardStart);
    return () => window.removeEventListener("keydown", handleKeyboardStart);
  }, [onStart, processingState]);

  return (
    <section className={styles.root}>
      <div className="panel-header">
        <h2>Run</h2>
        <div className="inline-actions">
          <button
            className="button primary"
            onClick={onStart}
            type="button"
            disabled={processingState === "running"}
            title="Start or resume (Ctrl+Enter)"
          >
            {processingState === "paused"
              ? "Resume"
              : processingState === "running"
                ? "Running…"
                : "Start"}
          </button>
          <button
            className="button secondary"
            onClick={onPause}
            type="button"
            disabled={processingState !== "running"}
          >
            Pause
          </button>
          <button
            className="button secondary danger"
            onClick={onCancel}
            type="button"
            disabled={
              processingState !== "running" && processingState !== "paused"
            }
          >
            Cancel
          </button>
          <button
            className="button secondary"
            onClick={onClearResponses}
            type="button"
            disabled={
              rowsLength === 0 ||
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
              disabled={rowsLength === 0 || processingState === "running"}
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
            onClick={onDownloadOutput}
            type="button"
            disabled={rowsLength === 0 || processingState === "running"}
          >
            Download output
          </button>
        </div>
      </div>

      <div className={styles.progressBlock}>
        <div className="progress-meta mono">
          <span>{processedPct}%</span>
          <span>
            {stats.processed} / {stats.total}
          </span>
          <span>remaining {remaining}</span>
          <span>
            current{" "}
            {stats.currentRowIndex != null ? stats.currentRowIndex + 1 : "-"}
          </span>
        </div>
        <div className="progress-track">
          <div
            className="progress-fill"
            style={{ width: `${processedPct}%` }}
          />
        </div>
      </div>

      {globalError ? <div className="notice error">{globalError}</div> : null}

      <div className="stack gap-8">
        <div className="panel-header">
          <h2>Live row activity</h2>
          <span className="muted mono">
            row {activity.rowIndex != null ? activity.rowIndex + 1 : "-"}
          </span>
        </div>
        <div className={styles.liveGrid}>
          <div>
            <div className="section-label">Prompt</div>
            <pre>{activity.prompt || "No active row."}</pre>
          </div>
          <div>
            <div className="section-label">Thinking</div>
            <pre>{activity.thinking || "No reasoning output captured."}</pre>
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
      <div className={styles.logList}>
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
  );
}
