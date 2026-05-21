import Papa from 'papaparse';
import type { CsvRow } from '../types';

export type ParsedCsv = {
  headers: string[];
  rows: CsvRow[];
  warnings: string[];
};

const sanitiseHeader = (value: string, index: number) => {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : `column_${index + 1}`;
};

export const parseCsvFile = (file: File): Promise<ParsedCsv> =>
  new Promise((resolve, reject) => {
    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      skipEmptyLines: 'greedy',
      complete: (results) => {
        const warnings: string[] = [];
        const originalHeaders = results.meta.fields ?? [];
        const headers = originalHeaders.map(sanitiseHeader);
        const duplicateHeaders = headers.filter((header, index) => headers.indexOf(header) !== index);

        if (headers.length === 0) {
          reject(new Error('CSV file does not appear to contain headers.'));
          return;
        }

        if (duplicateHeaders.length > 0) {
          warnings.push(`Duplicate headers detected: ${Array.from(new Set(duplicateHeaders)).join(', ')}`);
        }

        const rows: CsvRow[] = (results.data ?? []).map((rawRow) => {
          const row: CsvRow = {};
          headers.forEach((header, index) => {
            const originalHeader = originalHeaders[index] ?? header;
            const value = rawRow[originalHeader];
            row[header] = value == null ? '' : String(value);
          });
          return row;
        });

        if ((results.errors ?? []).length > 0) {
          warnings.push(
            ...results.errors.map((error) => `CSV parse issue on row ${error.row ?? '?'}: ${error.message}`),
          );
        }

        resolve({ headers, rows, warnings });
      },
      error: (error) => reject(error),
    });
  });

export const exportCsv = (headers: string[], rows: CsvRow[]) =>
  Papa.unparse({
    fields: headers,
    data: rows.map((row) => headers.map((header) => row[header] ?? '')),
  });
