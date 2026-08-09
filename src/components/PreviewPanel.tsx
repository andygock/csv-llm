import { useEffect, useState, type RefObject } from "react";
import type { CsvRow, ImageAsset, ProcessingState } from "../types";
import styles from "./PreviewPanel.module.css";

type PreviewPanelProps = {
  previewRows: CsvRow[];
  displayedHeaders: string[];
  displaySelectedOnly: boolean;
  setDisplaySelectedOnly: (
    value: boolean | ((current: boolean) => boolean),
  ) => void;
  processingState: ProcessingState;
  currentRowIndex: number | null;
  refreshingRowIndex: number | null;
  onRegenerateRow: (rowIndex: number) => void;
  firstPreviewRowRef: RefObject<HTMLTableRowElement | null>;
  imageAssets: ImageAsset[];
};

const PREVIEW_PAGE_SIZE = 100;

export function PreviewPanel({
  previewRows,
  displayedHeaders,
  displaySelectedOnly,
  setDisplaySelectedOnly,
  processingState,
  currentRowIndex,
  refreshingRowIndex,
  onRegenerateRow,
  firstPreviewRowRef,
  imageAssets,
}: PreviewPanelProps) {
  const totalPages = Math.max(
    1,
    Math.ceil(previewRows.length / PREVIEW_PAGE_SIZE),
  );
  const [page, setPage] = useState(0);
  const pageStart = page * PREVIEW_PAGE_SIZE;
  const visibleRows = previewRows.slice(
    pageStart,
    pageStart + PREVIEW_PAGE_SIZE,
  );

  useEffect(() => {
    setPage((current) => Math.min(current, totalPages - 1));
  }, [totalPages]);

  useEffect(() => {
    if (currentRowIndex == null) return;
    setPage(Math.floor(currentRowIndex / PREVIEW_PAGE_SIZE));
  }, [currentRowIndex]);

  return (
    <section className={styles.root}>
      <div className="panel-header">
        <h2>Preview</h2>
        <div className="inline-actions">
          <span className="muted mono">
            {previewRows.length === 0
              ? "showing 0 rows"
              : `showing ${pageStart + 1}-${Math.min(pageStart + PREVIEW_PAGE_SIZE, previewRows.length)} of ${previewRows.length} rows`}
          </span>
          <button
            className="button secondary"
            type="button"
            onClick={() => setPage((current) => Math.max(0, current - 1))}
            disabled={page === 0}
          >
            Previous
          </button>
          <span className="muted mono">
            page {page + 1}/{totalPages}
          </span>
          <button
            className="button secondary"
            type="button"
            onClick={() =>
              setPage((current) => Math.min(totalPages - 1, current + 1))
            }
            disabled={page >= totalPages - 1}
          >
            Next
          </button>
          <label className="checkbox-item">
            <input
              type="checkbox"
              checked={displaySelectedOnly}
              onChange={() => setDisplaySelectedOnly((value) => !value)}
            />
            <span>Display selected columns only</span>
          </label>
        </div>
      </div>

      <div className={styles.tableWrap}>
        <table>
          <thead>
            <tr>
              <th>#</th>
              {imageAssets.length > 0 ? <th>Image preview</th> : null}
              {displayedHeaders.map((header) => (
                <th
                  key={header}
                  className={header === "response" ? styles.responseHeader : ""}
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
                  colSpan={
                    displayedHeaders.length + (imageAssets.length > 0 ? 2 : 1)
                  }
                  className={styles.emptyCell}
                >
                  Load a spreadsheet or images to preview data.
                </td>
              </tr>
            ) : null}
            {visibleRows.map((row, pageRowIndex) => {
              const rowIndex = pageStart + pageRowIndex;
              return (
                <tr
                  key={`row-${rowIndex}`}
                  ref={rowIndex === 0 ? firstPreviewRowRef : undefined}
                >
                  <td className="mono">{rowIndex + 1}</td>
                  {imageAssets.length > 0 ? (
                    <td className={styles.thumbnailCell}>
                      {imageAssets[rowIndex] ? (
                        <a
                          href={imageAssets[rowIndex].thumbnailUrl}
                          target="_blank"
                          rel="noreferrer"
                          title={`Open ${imageAssets[rowIndex].fileName}`}
                        >
                          <img
                            className={styles.thumbnail}
                            src={imageAssets[rowIndex].thumbnailUrl}
                            alt={`Preview of ${imageAssets[rowIndex].fileName}`}
                          />
                        </a>
                      ) : null}
                    </td>
                  ) : null}
                  {displayedHeaders.map((header) => {
                    const isRowGenerating =
                      (processingState === "running" &&
                        currentRowIndex === rowIndex) ||
                      refreshingRowIndex === rowIndex;

                    return (
                      <td
                        key={`${rowIndex}-${header}`}
                        className={
                          header === "response" ? styles.responseCell : ""
                        }
                      >
                        {header === "response" ? (
                          <div
                            className={`${styles.responseCellContent} ${isRowGenerating ? "is-generating" : ""}`}
                          >
                            {isRowGenerating && !row[header] ? (
                              <div
                                className={styles.responseCellSpacer}
                                aria-hidden="true"
                              />
                            ) : null}
                            <div
                              className={`${styles.responseText} ${isRowGenerating ? "is-hidden" : ""}`}
                            >
                              {row[header] ?? ""}
                            </div>
                            {isRowGenerating ? (
                              <div
                                className={styles.responseProgress}
                                aria-hidden="true"
                              >
                                <span />
                              </div>
                            ) : null}
                            <button
                              type="button"
                              className={styles.responseRefreshButton}
                              title={`Regenerate response for row ${rowIndex + 1}`}
                              aria-label={`Regenerate response for row ${rowIndex + 1}`}
                              onClick={() => onRegenerateRow(rowIndex)}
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
                          <div className={styles.cellValue}>
                            {row[header] ?? ""}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
