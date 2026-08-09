import { describe, expect, it } from "vitest";
import {
  MAX_IMAGE_BATCH_BYTES,
  MAX_IMAGE_COUNT,
  parseImageFiles,
} from "./images";

describe("image batch limits", () => {
  it("rejects excessive image counts before reading files", async () => {
    const files = Array.from({ length: MAX_IMAGE_COUNT + 1 }, (_, index) => ({
      name: `${index}.png`,
      size: 1,
      type: "image/png",
    })) as File[];

    await expect(parseImageFiles(files)).rejects.toThrow("no more than");
  });

  it("rejects excessive aggregate bytes before reading files", async () => {
    const files = [
      {
        name: "large.png",
        size: MAX_IMAGE_BATCH_BYTES + 1,
        type: "image/png",
      },
    ] as File[];

    await expect(parseImageFiles(files)).rejects.toThrow("200 MB");
  });
});
