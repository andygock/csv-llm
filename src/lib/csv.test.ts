import { describe, expect, it } from "vitest";
import {
  exportSpreadsheet,
  makeUniqueHeaders,
  MAX_SPREADSHEET_BYTES,
  parseSpreadsheetFile,
} from "./csv";

describe("spreadsheet safety", () => {
  it("renames duplicate and colliding blank headers without losing columns", () => {
    const result = makeUniqueHeaders(["Name", "Name", "", "column_3"]);

    expect(result.headers).toEqual([
      "Name",
      "Name_2",
      "column_3",
      "column_3_2",
    ]);
    expect(new Set(result.headers).size).toBe(result.headers.length);
  });

  it("escapes formula-like values in delimited exports", async () => {
    const exported = await exportSpreadsheet(
      ["response"],
      [{ response: '=HYPERLINK("https://example.invalid")' }],
      "csv",
    );

    expect(String(exported.data)).toContain("'=HYPERLINK");
  });

  it("rejects oversized spreadsheet files before parsing", async () => {
    const oversized = {
      name: "large.xlsx",
      size: MAX_SPREADSHEET_BYTES + 1,
    } as File;

    await expect(parseSpreadsheetFile(oversized)).rejects.toThrow("100 MB");
  });
});
