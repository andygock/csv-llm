import { useCallback, useEffect, useRef, useState } from "react";
import { parseSpreadsheetFile } from "./lib/csv";
import { parseImageFiles } from "./lib/images";
import styles from "./App.module.css";
import { AppFooter } from "./components/AppFooter";
import { AppHeader } from "./components/AppHeader";
import { InferencePanel } from "./components/InferencePanel";
import { InputPanel } from "./components/InputPanel";
import { PreviewPanel } from "./components/PreviewPanel";
import { StatsPanel } from "./components/StatsPanel";
import { RunPanel } from "./components/RunPanel";
import { useInferenceSession } from "./hooks/useInferenceSession";
import { useSpreadsheetState } from "./hooks/useSpreadsheetState";

const APP_TITLE = "CSV LLM Processor";

export default function App() {
  const shouldScrollPreviewRef = useRef(false);
  const firstPreviewRowRef = useRef<HTMLTableRowElement | null>(null);
  const inputLoadIdRef = useRef(0);
  const [inputBusy, setInputBusy] = useState(false);

  const spreadsheet = useSpreadsheetState();
  const inference = useInferenceSession({
    rows: spreadsheet.rows,
    setRows: spreadsheet.setRows,
    headers: spreadsheet.headers,
    selectedColumns: spreadsheet.selectedColumns,
    setSelectedColumns: spreadsheet.setSelectedColumns,
    fileName: spreadsheet.fileName,
    exportFormat: spreadsheet.exportFormat,
    imageAssets: spreadsheet.imageAssets,
    onFreshRunStart: () => {
      shouldScrollPreviewRef.current = true;
    },
  });

  const handleParsedSpreadsheet = useCallback(
    async (file: File) => {
      const loadId = inputLoadIdRef.current + 1;
      inputLoadIdRef.current = loadId;
      setInputBusy(true);
      // Loading a new data source invalidates any in-flight row callbacks before parsing starts.
      inference.resetRunState(spreadsheet.rows.length);
      inference.addLog("Parsing spreadsheet file.", "info");

      try {
        const parsed = await parseSpreadsheetFile(file);
        if (inputLoadIdRef.current !== loadId) return;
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

        spreadsheet.setFileName(file.name);
        spreadsheet.setImageAssets([]);
        spreadsheet.setInputFormat(parsed.format);
        spreadsheet.setExportFormat(parsed.format);
        spreadsheet.setHeaders(nextHeaders);
        spreadsheet.setRows(nextRows);

        const savedSelectedColumns = spreadsheet.selectedColumns;
        const restoredSelectedColumns = savedSelectedColumns.filter((column) =>
          selectableHeaders.includes(column),
        );

        if (savedSelectedColumns.length > 0) {
          spreadsheet.setSelectedColumns(restoredSelectedColumns);
          if (restoredSelectedColumns.length < savedSelectedColumns.length) {
            inference.addLog(
              "Some restored input columns were not found in the loaded spreadsheet and were left out.",
              "warn",
            );
          }
        } else {
          const currentPreset = inference.selectedSystemPreset;
          if (
            !currentPreset ||
            !inference.applyPresetColumnHeadingSelectors(
              currentPreset,
              selectableHeaders,
            )
          ) {
            spreadsheet.setSelectedColumns([]);
          }
        }
        spreadsheet.setSpreadsheetWarnings(parsed.warnings);

        // Reset run-time state whenever a new spreadsheet is loaded without
        // touching the freshly parsed rows.
        inference.resetRunState(nextRows.length);

        inference.addLog(
          `Loaded ${file.name} as ${parsed.formatLabel} with ${nextRows.length} row${nextRows.length === 1 ? "" : "s"}.`,
          "success",
        );
        if (parsed.warnings.length > 0) {
          parsed.warnings.forEach((warning) =>
            inference.addLog(warning, "warn"),
          );
        }
        if (parsed.headers.includes("response")) {
          inference.addLog(
            "Input spreadsheet already contains a response column. Existing values will be reused and can be overwritten.",
            "warn",
          );
        }
      } catch (error) {
        if (inputLoadIdRef.current !== loadId) return;
        const message =
          error instanceof Error
            ? error.message
            : "Unknown spreadsheet parse error.";
        inference.addLog(message, "error");
      } finally {
        if (inputLoadIdRef.current === loadId) setInputBusy(false);
      }
    },
    [inference, spreadsheet],
  );

  const handleSelectedImages = useCallback(
    async (files: File[]) => {
      const loadId = inputLoadIdRef.current + 1;
      inputLoadIdRef.current = loadId;
      setInputBusy(true);
      inference.resetRunState(spreadsheet.rows.length);
      inference.addLog(
        `Preparing ${files.length} image${files.length === 1 ? "" : "s"}.`,
        "info",
      );

      try {
        const parsed = await parseImageFiles(files);
        if (inputLoadIdRef.current !== loadId) {
          parsed.assets.forEach((asset) =>
            URL.revokeObjectURL(asset.thumbnailUrl),
          );
          return;
        }
        const nextRows = parsed.assets.map((asset) => ({
          filename: asset.fileName,
          response: "",
        }));

        spreadsheet.setFileName(
          parsed.assets.length === 1
            ? parsed.assets[0].fileName
            : `${parsed.assets.length} images`,
        );
        spreadsheet.setInputFormat("csv");
        spreadsheet.setExportFormat("csv");
        spreadsheet.setHeaders(["filename", "response"]);
        spreadsheet.setRows(nextRows);
        spreadsheet.setSelectedColumns(["filename"]);
        spreadsheet.setSpreadsheetWarnings(parsed.warnings);
        spreadsheet.setImageAssets(parsed.assets);
        inference.resetRunState(nextRows.length);

        inference.addLog(
          `Loaded ${parsed.assets.length} image${parsed.assets.length === 1 ? "" : "s"} for multimodal inference.`,
          "success",
        );
        parsed.warnings.forEach((warning) => inference.addLog(warning, "warn"));
      } catch (error) {
        if (inputLoadIdRef.current !== loadId) return;
        inference.addLog(
          error instanceof Error
            ? error.message
            : "Unknown image loading error.",
          "error",
        );
      } finally {
        if (inputLoadIdRef.current === loadId) setInputBusy(false);
      }
    },
    [inference, spreadsheet],
  );

  useEffect(() => {
    // Keep the browser tab title aligned with the active run progress.
    // stats.total is already capped by the user-selected row limit.
    if (
      inference.processingState === "running" ||
      inference.processingState === "paused"
    ) {
      const totalRows = Math.max(inference.stats.total, 0);
      const completedPct =
        totalRows > 0
          ? Math.min(
              100,
              Math.round((inference.stats.processed / totalRows) * 100),
            )
          : 0;
      document.title = `${completedPct}% - ${APP_TITLE}`;
      return;
    }

    document.title = APP_TITLE;
  }, [
    inference.processingState,
    inference.stats.processed,
    inference.stats.total,
  ]);

  useEffect(() => {
    if (!shouldScrollPreviewRef.current) return;
    if (
      inference.processingState !== "running" ||
      spreadsheet.previewRows.length === 0
    )
      return;

    shouldScrollPreviewRef.current = false;

    const targetRow = firstPreviewRowRef.current;
    if (!targetRow) return;

    window.requestAnimationFrame(() => {
      targetRow.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }, [inference.processingState, spreadsheet.previewRows.length]);

  const remaining = Math.max(
    inference.stats.total - inference.stats.processed,
    0,
  );

  return (
    <div className={styles.shell}>
      <AppHeader
        processingState={inference.processingState}
        stats={inference.stats}
        remaining={remaining}
        theme={inference.theme}
        onToggleTheme={inference.toggleTheme}
      />

      <main className={styles.layoutGrid}>
        <div className={styles.leftColumn}>
          <InputPanel
            fileName={spreadsheet.fileName}
            inputFormat={spreadsheet.inputFormat}
            selectedColumns={spreadsheet.selectedColumns}
            selectableColumns={spreadsheet.selectableColumns}
            spreadsheetWarnings={spreadsheet.spreadsheetWarnings}
            responseColumnExists={spreadsheet.headers.includes("response")}
            disabled={
              inputBusy ||
              inference.processingState === "running" ||
              inference.processingState === "paused"
            }
            busy={inputBusy}
            onFileSelected={handleParsedSpreadsheet}
            onImagesSelected={handleSelectedImages}
            imageCount={spreadsheet.imageAssets.length}
            onSelectAllColumns={spreadsheet.selectAllColumns}
            onClearSelectedColumns={spreadsheet.clearSelectedColumns}
            onToggleColumn={spreadsheet.toggleSelectedColumn}
          />

          <StatsPanel tokenStats={inference.tokenStats} />
        </div>

        <InferencePanel
          config={inference.config}
          setConfig={inference.setConfig}
          models={inference.models}
          modelsLoading={inference.modelsLoading}
          modelsError={inference.modelsError}
          selectedColumns={spreadsheet.selectedColumns}
          setSelectedColumns={spreadsheet.setSelectedColumns}
          systemPrompt={inference.systemPrompt}
          setSystemPrompt={inference.setSystemPrompt}
          promptTemplate={inference.promptTemplate}
          setPromptTemplate={inference.setPromptTemplate}
          systemPresetId={inference.systemPresetId}
          setSystemPresetId={inference.setSystemPresetId}
          formatterPresetId={inference.formatterPresetId}
          setFormatterPresetId={inference.setFormatterPresetId}
          selectableColumns={spreadsheet.selectableColumns}
          onApplyPresetColumnHeadingSelectors={
            inference.applyPresetColumnHeadingSelectors
          }
          onApplyEnvDefaults={inference.applyEnvDefaults}
          onRefreshModels={() => void inference.refreshModels()}
        />

        <RunPanel
          processingState={inference.processingState}
          stats={inference.stats}
          activity={inference.activity}
          logs={inference.logs}
          globalError={inference.globalError}
          rowsLength={spreadsheet.rows.length}
          exportFormat={spreadsheet.exportFormat}
          setExportFormat={spreadsheet.setExportFormat}
          onStart={() => void inference.handleStart()}
          onPause={inference.handlePause}
          onCancel={inference.handleCancel}
          onClearResponses={inference.clearResponses}
          onDownloadOutput={inference.downloadOutput}
        />
      </main>

      <PreviewPanel
        previewRows={spreadsheet.previewRows}
        displayedHeaders={spreadsheet.displayedHeaders}
        displaySelectedOnly={spreadsheet.displaySelectedOnly}
        setDisplaySelectedOnly={spreadsheet.setDisplaySelectedOnly}
        processingState={inference.processingState}
        currentRowIndex={inference.stats.currentRowIndex}
        refreshingRowIndex={inference.refreshingRowIndex}
        onRegenerateRow={inference.handleRegenerateRow}
        firstPreviewRowRef={firstPreviewRowRef}
        imageAssets={spreadsheet.imageAssets}
      />

      <AppFooter />
    </div>
  );
}
