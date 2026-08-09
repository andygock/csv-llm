import type { FormatterPreset, PromptPreset } from "../types";

const BASE_SYSTEM_PROMPT_PRESETS: PromptPreset[] = [
  {
    id: "expense-category",
    label: "Expense category",
    value:
      "Classify the expense into one practical category such as Food, Travel, Office, Software, Utilities, Rent, Marketing, or Other. Respond with only the category name.",
    columnHeadingSelectors: ["Description", "Merchant", "Amount"],
  },
  {
    id: "contact-cleanup-note",
    label: "Contact cleanup note",
    value:
      "Review the contact record and return one concise cleanup note, such as missing email, missing phone, duplicate-looking name, or looks complete. Do not invent missing details.",
    columnHeadingSelectors: ["Name", "Email", "Phone", "Company"],
  },
  {
    id: "product-description",
    label: "Product description",
    value:
      "Write a clear one-sentence product description from the selected row fields. Keep it factual, plain-language, and suitable for a spreadsheet cell.",
    columnHeadingSelectors: ["Product Name", "Category", "Features"],
  },
  {
    id: "address-format-check",
    label: "Address format check",
    value:
      "Check whether the address fields look complete enough for mailing. Respond with Complete, Missing details, or Needs review, followed by a short reason.",
    columnHeadingSelectors: ["Street", "City", "State", "Postcode", "Country"],
  },
  {
    id: "event-attendee-tag",
    label: "Event attendee tag",
    value:
      "Create one short tag for the attendee based on the selected row fields, such as Speaker, Sponsor, VIP, Press, Staff, Student, or General. Respond with only the tag.",
    columnHeadingSelectors: ["Name", "Organisation", "Role", "Ticket Type"],
  },
  {
    id: "image-description-demo",
    label: "Image description",
    value:
      "Describe the attached image in one concise, factual paragraph. Mention the main subject, setting, visible actions, and important readable text when present. Do not invent details that cannot be seen. If no image is attached or the image cannot be understood, say so clearly.",
    // Image batches create this column automatically, keeping the filename in
    // the text prompt while the image itself is sent as multimodal content.
    columnHeadingSelectors: ["filename"],
  },
  {
    id: "blank",
    label: "Blank",
    value: "",
  },
];

const customPresetModules = import.meta.glob<{
  SYSTEM_PROMPT_PRESETS?: PromptPreset[];
  default?: PromptPreset[];
}>("./presets_custom.ts", { eager: true });

const CUSTOM_SYSTEM_PROMPT_PRESETS = Object.values(customPresetModules).flatMap(
  (module) => module.SYSTEM_PROMPT_PRESETS ?? module.default ?? [],
);

const mergePromptPresets = (
  basePresets: PromptPreset[],
  customPresets: PromptPreset[],
) => {
  const merged = new Map(basePresets.map((preset) => [preset.id, preset]));
  customPresets.forEach((preset) => merged.set(preset.id, preset));
  return [...merged.values()];
};

export const SYSTEM_PROMPT_PRESETS: PromptPreset[] = mergePromptPresets(
  BASE_SYSTEM_PROMPT_PRESETS,
  CUSTOM_SYSTEM_PROMPT_PRESETS,
);

// Prefer the first custom preset when a local install-specific preset file exists.
// This lets custom installs start from their own default prompt without changing
// the built-in preset list order.
export const DEFAULT_SYSTEM_PROMPT_PRESET =
  CUSTOM_SYSTEM_PROMPT_PRESETS[0] ?? SYSTEM_PROMPT_PRESETS[0];

export const DEFAULT_SYSTEM_PROMPT =
  DEFAULT_SYSTEM_PROMPT_PRESET?.value ?? "";

export const FORMATTER_PRESETS: FormatterPreset[] = [
  {
    id: "labelled-lines",
    label: "Field: value lines",
    description: "Each selected column becomes its own line.",
    template: ["Process the following data:", "", "{{selected_labelled}}"].join(
      "\n",
    ),
  },
  {
    id: "joined-inline",
    label: "Single-line concatenation",
    description: "Selected column values joined on a single line.",
    template: ["Process this data:", "", "{{selected_joined}}"].join("\n"),
  },
  {
    id: "json-object",
    label: "Compact JSON object",
    description: "Selected columns rendered as JSON.",
    template: ["Process this JSON row object:", "{{selected_json}}"].join("\n"),
  },
  {
    id: "instruction-heavy",
    label: "Instruction + row details",
    description: "Longer prompt suitable for more complex extraction.",
    template: [
      "You are processing one row from a CSV file.",
      "Use only the row values below.",
      "Do not invent missing facts.",
      "",
      "{{selected_labelled}}",
    ].join("\n"),
  },
];
