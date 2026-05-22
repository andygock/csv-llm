import { useMemo, useState, type ChangeEvent, type DragEvent } from "react";
import { StatPill } from "./StatPill";
import { StatPillRow } from "./StatPillRow";
import { HelpDialog } from "./HelpDialog";
import type { ProcessingTokenStats } from "../types";
import type { SpreadsheetFormat } from "../lib/csv";
import styles from "./InputPanel.module.css";

type InputPanelProps = {
  fileName: string;
  inputFormat: SpreadsheetFormat;
  selectedColumns: string[];
  selectableColumns: string[];
  spreadsheetWarnings: string[];
  responseColumnExists: boolean;
  tokenStats: ProcessingTokenStats;
  onFileSelected: (file: File) => Promise<void> | void;
  onSelectAllColumns: () => void;
  onClearSelectedColumns: () => void;
  onToggleColumn: (column: string) => void;
};

type TokenSummary = {
  usedRowsWithUsage: number;
  avgTokensPerRow: number;
  minTokensPerRow: number;
  maxTokensPerRow: number;
  usedRowsWithDurations: number;
  avgDurationMs: number;
  minDurationMs: number;
  maxDurationMs: number;
};

const statsHelp = (
  <ul>
    <li>
      <code>total tokens</code> = all prompt plus completion tokens
    </li>
    <li>
      <code>input tokens</code> = tokens sent to the model
    </li>
    <li>
      <code>output tokens</code> = tokens returned by the model
    </li>
    <li>
      <code>cached tokens</code> = reused input tokens reported by the
      Responses API
    </li>
    <li>
      <code>rows with usage</code> = rows that produced token or byte stats
    </li>
    <li>
      <code>tokens/row</code> = average tokens per processed row
    </li>
    <li>
      <code>token min/max</code> = smallest and largest per-row token count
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
      <code>duration min/max</code> = shortest and longest row times
    </li>
  </ul>
);

export function InputPanel({
  fileName,
  inputFormat,
  selectedColumns,
  selectableColumns,
  spreadsheetWarnings,
  responseColumnExists,
  tokenStats,
  onFileSelected,
  onSelectAllColumns,
  onClearSelectedColumns,
  onToggleColumn,
}: InputPanelProps) {
  const [dragActive, setDragActive] = useState(false);

  const summary = useMemo<TokenSummary>(() => {
    const usedRowsWithUsage = tokenStats.perRowTokens.length;
    const usedRowsWithDurations = tokenStats.perRowDurations?.length ?? 0;

    return {
      usedRowsWithUsage,
      avgTokensPerRow:
        usedRowsWithUsage > 0
          ? Math.round(tokenStats.totalTokens / usedRowsWithUsage)
          : 0,
      minTokensPerRow:
        usedRowsWithUsage > 0 ? Math.min(...tokenStats.perRowTokens) : 0,
      maxTokensPerRow:
        usedRowsWithUsage > 0 ? Math.max(...tokenStats.perRowTokens) : 0,
      usedRowsWithDurations,
      avgDurationMs:
        usedRowsWithDurations > 0
          ? Math.round((tokenStats.totalDurationMs ?? 0) / usedRowsWithDurations)
          : 0,
      minDurationMs:
        usedRowsWithDurations > 0
          ? Math.min(...(tokenStats.perRowDurations ?? []))
          : 0,
      maxDurationMs:
        usedRowsWithDurations > 0
          ? Math.max(...(tokenStats.perRowDurations ?? []))
          : 0,
    };
  }, [tokenStats]);

  const handleFileInput = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    await onFileSelected(file);
    event.target.value = "";
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0];
    if (!file) return;
    await onFileSelected(file);
  };

  return (
    <section className={styles.root}>
      <div className="panel-header">
        <h2>Input</h2>
        <span className={`muted mono ${styles.muted}`}>
          {fileName ? `${fileName} -> ${inputFormat.toUpperCase()}` : "No file loaded"}
        </span>
      </div>

      <div
        className={`${styles.dropzone} ${dragActive ? "active" : ""}`}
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
        onDrop={handleDrop}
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
        <div className={styles.noticeWarn}>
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
          <span className={`muted mono ${styles.muted}`}>
            selected {selectedColumns.length}
          </span>
          <button
            className="button secondary"
            type="button"
            onClick={onSelectAllColumns}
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
            onClick={onClearSelectedColumns}
            disabled={selectableColumns.length === 0 || selectedColumns.length === 0}
          >
            Unselect all
          </button>
        </div>
      </div>

      <div className={styles.columnsGrid}>
        {selectableColumns.length === 0 ? (
          <div className={`muted ${styles.muted}`}>
            Load a spreadsheet to choose columns.
          </div>
        ) : null}
        {selectableColumns.map((column) => (
          <label key={column} className={`${styles.checkboxItem} mono`}>
            <input
              type="checkbox"
              checked={selectedColumns.includes(column)}
              onChange={() => onToggleColumn(column)}
            />
            <span>{column}</span>
          </label>
        ))}
      </div>

      {responseColumnExists ? (
        <div className={styles.noticeInfo}>
          The output column is fixed as <code>response</code>.
        </div>
      ) : null}

      <div className={styles.statsPanel}>
        <div className={styles.statsPanelHeader}>
          <strong>Stats</strong>
          <HelpDialog title="Stats labels" buttonLabel="Help for stats labels">
            {statsHelp}
          </HelpDialog>
        </div>
        {tokenStats.perRowTokens.length === 0 &&
        (tokenStats.perRowDurations ?? []).length === 0 ? (
          <div className={`muted ${styles.muted}`}>No stats available.</div>
        ) : (
          <>
            {!tokenStats.tokensAvailable ? (
              <div className={`muted ${styles.muted}`}>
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
                <StatPill label="rows with usage" value={summary.usedRowsWithUsage} />
                <StatPill label="tokens/row" value={summary.avgTokensPerRow} />
                <StatPill
                  label="token min/max"
                  value={`${summary.minTokensPerRow}/${summary.maxTokensPerRow}`}
                />
                <StatPill label="input bytes" value={tokenStats.totalBytesIn} />
                <StatPill label="output bytes" value={tokenStats.totalBytesOut} />
                <StatPill
                  label="total ms"
                  value={tokenStats.totalDurationMs ?? 0}
                />
                <StatPill label="ms/row" value={summary.avgDurationMs} />
                <StatPill
                  label="duration min/max"
                  value={`${summary.minDurationMs}/${summary.maxDurationMs}`}
                />
              </StatPillRow>
            )}
          </>
        )}
      </div>
    </section>
  );
}
