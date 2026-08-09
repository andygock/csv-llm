import type { CsvRow } from "../types";

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const toSelectedEntries = (row: CsvRow, selectedColumns: string[]) =>
  selectedColumns.map((column) => [column, row[column] ?? ""] as const);

export const buildDerivedTemplateValues = (
  row: CsvRow,
  selectedColumns: string[],
) => {
  const selectedEntries = toSelectedEntries(row, selectedColumns);
  const selectedLabelled = selectedEntries
    .map(([key, value]) => `${key}: ${value}`)
    .join("\n");
  const selectedJoined = selectedEntries
    .map(([key, value]) => `${key}=${value}`)
    .join(" | ");
  const selectedJson = JSON.stringify(
    Object.fromEntries(selectedEntries),
    null,
    2,
  );
  const allLabelled = Object.entries(row)
    .map(([key, value]) => `${key}: ${value ?? ""}`)
    .join("\n");
  const allJson = JSON.stringify(row, null, 2);

  return {
    selected_labelled: selectedLabelled,
    selected_joined: selectedJoined,
    selected_json: selectedJson,
    all_labelled: allLabelled,
    all_json: allJson,
  };
};

export const renderPromptTemplate = (
  template: string,
  row: CsvRow,
  selectedColumns: string[],
) => {
  let output = template;
  const derived = buildDerivedTemplateValues(row, selectedColumns);

  Object.entries(derived).forEach(([key, value]) => {
    // A callback keeps spreadsheet values such as "$&" literal instead of
    // letting String.replace interpret them as replacement-pattern tokens.
    output = output.replace(
      new RegExp(`{{\\s*${escapeRegExp(key)}\\s*}}`, "g"),
      () => value,
    );
  });

  Object.entries(row).forEach(([key, value]) => {
    const literalValue = value ?? "";
    output = output.replace(
      new RegExp(`{{\\s*row\\.${escapeRegExp(key)}\\s*}}`, "g"),
      () => literalValue,
    );
    output = output.replace(
      new RegExp(`{{\\s*${escapeRegExp(key)}\\s*}}`, "g"),
      () => literalValue,
    );
  });

  output = output.replace(
    /{{\s*selected_columns\s*}}/g,
    selectedColumns.join(", "),
  );
  output = output.replace(
    /{{\s*all_columns\s*}}/g,
    Object.keys(row).join(", "),
  );

  return output;
};
