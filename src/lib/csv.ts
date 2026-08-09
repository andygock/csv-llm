import Papa from "papaparse";
import type { BookType } from "xlsx";
import type { CsvRow } from "../types";

export type SpreadsheetFormat =
  "csv" | "tsv" | "xlsx" | "xls" | "xlsm" | "xlsb" | "ods" | "html";

export type ParsedSpreadsheet = {
  headers: string[];
  rows: CsvRow[];
  warnings: string[];
  format: SpreadsheetFormat;
  formatLabel: string;
};

export type ExportedSpreadsheet = {
  data: BlobPart;
  mimeType: string;
  extension: string;
  formatLabel: string;
};

type XlsxModule = typeof import("xlsx");

export const MAX_SPREADSHEET_BYTES = 100 * 1024 * 1024;

export const spreadsheetFormatOptions: Array<{
  value: SpreadsheetFormat;
  label: string;
}> = [
  { value: "csv", label: "CSV (.csv)" },
  { value: "tsv", label: "Tab-separated (.tsv)" },
  { value: "xlsx", label: "Excel workbook (.xlsx)" },
  { value: "xls", label: "Excel 97-2004 (.xls)" },
  { value: "xlsm", label: "Excel macro-enabled (.xlsm)" },
  { value: "xlsb", label: "Excel binary (.xlsb)" },
  { value: "ods", label: "OpenDocument spreadsheet (.ods)" },
  { value: "html", label: "HTML table (.html)" },
];

const spreadsheetFormatLabels = new Map(
  spreadsheetFormatOptions.map((option) => [option.value, option.label]),
);

const extensionFormatMap = new Map<string, SpreadsheetFormat>([
  ["csv", "csv"],
  ["tsv", "tsv"],
  ["txt", "tsv"],
  ["xlsx", "xlsx"],
  ["xls", "xls"],
  ["xlsm", "xlsm"],
  ["xlsb", "xlsb"],
  ["ods", "ods"],
  ["fods", "ods"],
  ["html", "html"],
  ["htm", "html"],
]);

const exportMimeTypes: Record<SpreadsheetFormat, string> = {
  csv: "text/csv;charset=utf-8",
  tsv: "text/tab-separated-values;charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12",
  xlsb: "application/vnd.ms-excel.sheet.binary.macroEnabled.12",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  html: "text/html;charset=utf-8",
};

const workbookBookTypes: Record<
  Exclude<SpreadsheetFormat, "csv" | "tsv">,
  BookType
> = {
  xlsx: "xlsx",
  xls: "biff8",
  xlsm: "xlsm",
  xlsb: "xlsb",
  ods: "ods",
  html: "html",
};

const sanitiseHeader = (value: string, index: number) => {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : `column_${index + 1}`;
};

export const makeUniqueHeaders = (values: unknown[]) => {
  const used = new Set<string>();
  const nextSuffix = new Map<string, number>();
  const renamed: string[] = [];

  const headers = values.map((value, index) => {
    const base = sanitiseHeader(String(value ?? ""), index);
    let candidate = base;
    let suffix = nextSuffix.get(base) ?? 2;

    while (used.has(candidate)) {
      candidate = `${base}_${suffix}`;
      suffix += 1;
    }

    nextSuffix.set(base, suffix);
    used.add(candidate);
    if (candidate !== base) renamed.push(`${base} -> ${candidate}`);
    return candidate;
  });

  return { headers, renamed };
};

const getFileExtension = (fileName: string) => {
  const match = /\.([^.]+)$/.exec(fileName.toLowerCase());
  return match?.[1] ?? "";
};

const getSpreadsheetFormat = (file: File): SpreadsheetFormat => {
  const extension = getFileExtension(file.name);
  return extensionFormatMap.get(extension) ?? "xlsx";
};

const getSpreadsheetFormatLabel = (format: SpreadsheetFormat) =>
  spreadsheetFormatLabels.get(format) ?? format.toUpperCase();

export const stripSpreadsheetExtension = (fileName: string) =>
  fileName.replace(
    /\.(csv|tsv|txt|xlsx|xls|xlsm|xlsb|ods|fods|html|htm)$/i,
    "",
  );

const parseDelimitedFile = (
  file: File,
  format: Extract<SpreadsheetFormat, "csv" | "tsv">,
): Promise<ParsedSpreadsheet> =>
  new Promise((resolve, reject) => {
    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      delimiter: format === "tsv" ? "\t" : undefined,
      skipEmptyLines: "greedy",
      complete: (results) => {
        const warnings: string[] = [];
        const originalHeaders = results.meta.fields ?? [];
        const { headers, renamed } = makeUniqueHeaders(originalHeaders);

        if (headers.length === 0) {
          reject(new Error("CSV file does not appear to contain headers."));
          return;
        }

        if (renamed.length > 0) {
          warnings.push(
            `Duplicate headers were renamed to preserve every column: ${renamed.join(", ")}`,
          );
        }

        const papaRenamedHeaders = results.meta.renamedHeaders;
        if (papaRenamedHeaders && Object.keys(papaRenamedHeaders).length > 0) {
          warnings.push(
            `Duplicate CSV headers were renamed to preserve every column: ${Object.keys(papaRenamedHeaders).join(", ")}`,
          );
        }

        const rows: CsvRow[] = (results.data ?? []).map((rawRow) => {
          const row: CsvRow = {};
          headers.forEach((header, index) => {
            const originalHeader = originalHeaders[index] ?? header;
            const value = rawRow[originalHeader];
            row[header] = value == null ? "" : String(value);
          });
          return row;
        });

        if ((results.errors ?? []).length > 0) {
          warnings.push(
            ...results.errors.map(
              (error) =>
                `CSV parse issue on row ${error.row ?? "?"}: ${error.message}`,
            ),
          );
        }

        resolve({
          headers,
          rows,
          warnings,
          format,
          formatLabel: getSpreadsheetFormatLabel(format),
        });
      },
      error: (error) => reject(error),
    });
  });

const parseWorkbookFile = async (
  file: File,
  format: Exclude<SpreadsheetFormat, "csv" | "tsv">,
): Promise<ParsedSpreadsheet> => {
  const XLSX = await import("xlsx");
  const workbook = XLSX.read(await file.arrayBuffer(), {
    cellDates: true,
    type: "array",
  });
  const sheetName = workbook.SheetNames[0];
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;

  if (!sheet) {
    throw new Error("Spreadsheet file does not contain any worksheets.");
  }

  const warnings: string[] = [];
  const data = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    blankrows: false,
    defval: "",
    header: 1,
    raw: false,
  });
  const firstRow = data[0] ?? [];
  const { headers, renamed } = makeUniqueHeaders(firstRow);

  if (headers.length === 0) {
    throw new Error("Spreadsheet file does not appear to contain headers.");
  }

  if (renamed.length > 0) {
    warnings.push(
      `Duplicate headers were renamed to preserve every column: ${renamed.join(", ")}`,
    );
  }

  if (workbook.SheetNames.length > 1) {
    warnings.push(
      `Loaded first worksheet "${sheetName}". ${workbook.SheetNames.length - 1} additional worksheet${
        workbook.SheetNames.length === 2 ? " was" : "s were"
      } ignored.`,
    );
  }

  const rows: CsvRow[] = data.slice(1).map((rawRow) => {
    const row: CsvRow = {};
    headers.forEach((header, index) => {
      const value = rawRow[index];
      row[header] = value == null ? "" : String(value);
    });
    return row;
  });

  return {
    headers,
    rows,
    warnings,
    format,
    formatLabel: getSpreadsheetFormatLabel(format),
  };
};

export const parseSpreadsheetFile = (
  file: File,
): Promise<ParsedSpreadsheet> => {
  if (file.size > MAX_SPREADSHEET_BYTES) {
    return Promise.reject(
      new Error("Spreadsheet files are limited to 100 MB."),
    );
  }

  const format = getSpreadsheetFormat(file);
  return format === "csv" || format === "tsv"
    ? parseDelimitedFile(file, format)
    : parseWorkbookFile(file, format);
};

const exportDelimited = (
  headers: string[],
  rows: CsvRow[],
  format: Extract<SpreadsheetFormat, "csv" | "tsv">,
) =>
  Papa.unparse(
    {
      fields: headers,
      data: rows.map((row) => headers.map((header) => row[header] ?? "")),
    },
    {
      delimiter: format === "tsv" ? "\t" : ",",
      // Prevent model-controlled values from becoming formulas when opened in a spreadsheet app.
      escapeFormulae: true,
    },
  );

const createWorkbook = (
  XLSX: XlsxModule,
  headers: string[],
  rows: CsvRow[],
) => {
  const worksheet = XLSX.utils.aoa_to_sheet([
    headers,
    ...rows.map((row) => headers.map((header) => row[header] ?? "")),
  ]);
  const workbook = XLSX.utils.book_new();
  // Keep output predictable: the app processes one logical table and writes it to one sheet.
  XLSX.utils.book_append_sheet(workbook, worksheet, "Processed");
  return workbook;
};

export const exportSpreadsheet = async (
  headers: string[],
  rows: CsvRow[],
  format: SpreadsheetFormat,
): Promise<ExportedSpreadsheet> => {
  const formatLabel = getSpreadsheetFormatLabel(format);

  if (format === "csv" || format === "tsv") {
    return {
      data: exportDelimited(headers, rows, format),
      mimeType: exportMimeTypes[format],
      extension: format,
      formatLabel,
    };
  }

  const XLSX = await import("xlsx");
  const workbook = createWorkbook(XLSX, headers, rows);
  const data = XLSX.write(workbook, {
    bookType: workbookBookTypes[format],
    type: format === "html" ? "string" : "array",
  }) as BlobPart;

  return {
    data,
    mimeType: exportMimeTypes[format],
    extension: format,
    formatLabel,
  };
};
