import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { CsvRow, ImageAsset } from "../types";
import type { SpreadsheetFormat } from "../lib/csv";

export type SpreadsheetState = {
  fileName: string;
  setFileName: Dispatch<SetStateAction<string>>;
  inputFormat: SpreadsheetFormat;
  setInputFormat: Dispatch<SetStateAction<SpreadsheetFormat>>;
  exportFormat: SpreadsheetFormat;
  setExportFormat: Dispatch<SetStateAction<SpreadsheetFormat>>;
  headers: string[];
  setHeaders: Dispatch<SetStateAction<string[]>>;
  rows: CsvRow[];
  setRows: Dispatch<SetStateAction<CsvRow[]>>;
  selectedColumns: string[];
  setSelectedColumns: Dispatch<SetStateAction<string[]>>;
  displaySelectedOnly: boolean;
  setDisplaySelectedOnly: Dispatch<SetStateAction<boolean>>;
  spreadsheetWarnings: string[];
  setSpreadsheetWarnings: Dispatch<SetStateAction<string[]>>;
  previewRows: CsvRow[];
  selectableColumns: string[];
  displayedHeaders: string[];
  imageAssets: ImageAsset[];
  setImageAssets: Dispatch<SetStateAction<ImageAsset[]>>;
  toggleSelectedColumn: (column: string) => void;
  selectAllColumns: () => void;
  clearSelectedColumns: () => void;
};

export function useSpreadsheetState(): SpreadsheetState {
  const [fileName, setFileName] = useState("");
  const [inputFormat, setInputFormat] = useState<SpreadsheetFormat>("csv");
  const [exportFormat, setExportFormat] = useState<SpreadsheetFormat>("csv");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<CsvRow[]>([]);
  const [selectedColumns, setSelectedColumns] = useState<string[]>([]);
  const [displaySelectedOnly, setDisplaySelectedOnly] = useState<boolean>(true);
  const [spreadsheetWarnings, setSpreadsheetWarnings] = useState<string[]>([]);
  const [imageAssets, setImageAssets] = useState<ImageAsset[]>([]);

  useEffect(() => {
    // Each replacement gets a cleanup closure for the previous batch, and the
    // current batch is also released when the application unmounts.
    return () => {
      imageAssets.forEach((asset) => URL.revokeObjectURL(asset.thumbnailUrl));
    };
  }, [imageAssets]);

  const selectableColumns = useMemo(
    () => headers.filter((header) => header !== "response"),
    [headers],
  );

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

  // Keep the preview aligned with the full loaded sheet so live updates remain visible.
  const previewRows = rows;

  const toggleSelectedColumn = useCallback((column: string) => {
    setSelectedColumns((current) =>
      current.includes(column)
        ? current.filter((item) => item !== column)
        : [...current, column],
    );
  }, []);

  const selectAllColumns = useCallback(() => {
    setSelectedColumns(selectableColumns);
  }, [selectableColumns]);

  const clearSelectedColumns = useCallback(() => {
    setSelectedColumns([]);
  }, []);

  return {
    fileName,
    setFileName,
    inputFormat,
    setInputFormat,
    exportFormat,
    setExportFormat,
    headers,
    setHeaders,
    rows,
    setRows,
    selectedColumns,
    setSelectedColumns,
    displaySelectedOnly,
    setDisplaySelectedOnly,
    spreadsheetWarnings,
    setSpreadsheetWarnings,
    previewRows,
    selectableColumns,
    displayedHeaders,
    imageAssets,
    setImageAssets,
    toggleSelectedColumn,
    selectAllColumns,
    clearSelectedColumns,
  };
}
