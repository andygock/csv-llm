import type { PromptPreset } from "../types";

// Copy this file to presets_custom.ts for install-specific presets.
// presets_custom.ts is intentionally ignored by git.
export const SYSTEM_PROMPT_PRESETS: PromptPreset[] = [
  {
    id: "customer-feedback-summary",
    label: "Customer feedback summary",
    value: [
      "Summarise the customer's feedback in one short, plain-language sentence.",
      "Keep the meaning accurate and do not add details that are not present.",
      "If the feedback is unclear, say so briefly.",
    ].join(" "),
    columnHeadingSelectors: ["Customer Name", "Feedback", "Rating"],
  },
  {
    id: "task-priority-helper",
    label: "Task priority helper",
    value:
      "Classify the task as High, Medium, or Low priority based on the selected row fields. Respond with only one of those three words.",
  },
  {
    id: "developer-ticket-summary",
    label: "Developer ticket summary",
    value:
      "Summarise the selected issue or bug report for a developer. Include the likely user impact and the next useful investigation step in one concise sentence.",
    columnHeadingSelectors: ["Title", "Description", "Steps to Reproduce"],
  },
];
