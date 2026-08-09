import type { ImageAsset } from "../types";

export const ACCEPTED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
] as const;

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_IMAGE_COUNT = 50;
export const MAX_IMAGE_BATCH_BYTES = 200 * 1024 * 1024;

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error(`Could not read ${file.name}.`));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });

export type ParsedImageBatch = {
  assets: ImageAsset[];
  warnings: string[];
};

/** Validate and encode a batch once so retries do not repeatedly read files. */
export async function parseImageFiles(
  files: File[],
): Promise<ParsedImageBatch> {
  if (files.length > MAX_IMAGE_COUNT) {
    throw new Error(`Select no more than ${MAX_IMAGE_COUNT} images at a time.`);
  }

  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  if (totalBytes > MAX_IMAGE_BATCH_BYTES) {
    throw new Error("The selected image batch exceeds the 200 MB limit.");
  }

  const warnings: string[] = [];
  const acceptedFiles = files.filter((file) => {
    if (
      !ACCEPTED_IMAGE_TYPES.includes(
        file.type as (typeof ACCEPTED_IMAGE_TYPES)[number],
      )
    ) {
      warnings.push(
        `${file.name} was skipped because its image type is unsupported.`,
      );
      return false;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      warnings.push(
        `${file.name} was skipped because it is larger than 20 MB.`,
      );
      return false;
    }
    return true;
  });

  const assets: ImageAsset[] = [];
  try {
    // Encode sequentially to avoid transiently duplicating every large file at once.
    for (const file of acceptedFiles) {
      assets.push({
        fileName: file.name,
        mimeType: file.type,
        dataUrl: await readAsDataUrl(file),
        thumbnailUrl: URL.createObjectURL(file),
      });
    }
  } catch (error) {
    assets.forEach((asset) => URL.revokeObjectURL(asset.thumbnailUrl));
    throw error;
  }

  if (assets.length === 0) {
    throw new Error(warnings[0] ?? "Select at least one supported image file.");
  }

  return { assets, warnings };
}
