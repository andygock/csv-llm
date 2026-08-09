import { useState, type ChangeEvent, type DragEvent } from "react";
import type { SpreadsheetFormat } from "../lib/csv";
import styles from "./InputPanel.module.css";

type InputPanelProps = {
  fileName: string;
  inputFormat: SpreadsheetFormat;
  selectedColumns: string[];
  selectableColumns: string[];
  spreadsheetWarnings: string[];
  responseColumnExists: boolean;
  disabled: boolean;
  onFileSelected: (file: File) => Promise<void> | void;
  onSelectAllColumns: () => void;
  onClearSelectedColumns: () => void;
  onToggleColumn: (column: string) => void;
};

export function InputPanel({
  fileName,
  inputFormat,
  selectedColumns,
  selectableColumns,
  spreadsheetWarnings,
  responseColumnExists,
  disabled,
  onFileSelected,
  onSelectAllColumns,
  onClearSelectedColumns,
  onToggleColumn,
}: InputPanelProps) {
  const [dragActive, setDragActive] = useState(false);

  const handleFileInput = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || disabled) return;
    await onFileSelected(file);
    event.target.value = "";
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    if (disabled) return;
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
        className={`${styles.dropzone} ${dragActive ? "active" : ""} ${disabled ? styles.dropzoneDisabled : ""}`}
        aria-disabled={disabled}
        onDragEnter={(event) => {
          event.preventDefault();
          if (disabled) return;
          setDragActive(true);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          if (disabled) return;
          setDragActive(true);
        }}
        onDragLeave={(event) => {
          event.preventDefault();
          setDragActive(false);
        }}
        onDrop={handleDrop}
      >
        <div className="dropzone-copy">
          <strong>
            {disabled ? "Spreadsheet locked during this run" : "Drop spreadsheet here"}
          </strong>
          <span>{disabled ? "Cancel the run before replacing it" : "or use the file picker"}</span>
        </div>
        <label className="button secondary">
          <input
            type="file"
            accept=".csv,.tsv,.txt,.xlsx,.xls,.xlsm,.xlsb,.ods,.fods,.html,.htm,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/vnd.oasis.opendocument.spreadsheet"
            onChange={handleFileInput}
            disabled={disabled}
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
    </section>
  );
}
