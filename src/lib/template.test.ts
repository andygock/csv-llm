import { describe, expect, it } from "vitest";
import { renderPromptTemplate } from "./template";

describe("prompt template rendering", () => {
  it("treats JavaScript replacement tokens as literal spreadsheet data", () => {
    const row = {
      Name: "$& and $1 and $` and $'",
    };

    expect(renderPromptTemplate("{{Name}}", row, ["Name"])).toBe(row.Name);
    expect(renderPromptTemplate("{{row.Name}}", row, ["Name"])).toBe(row.Name);
  });
});
