# CSV LLM Processor

CSV LLM Processor is a local spreadsheet and image-batch inference workspace for running one-row-at-a-time LLM processing against an OpenAI-compatible endpoint such as LM Studio.

It loads a spreadsheet or a batch of images, builds a prompt from a reusable template, and writes the final answer back into a `response` column for export.

## Features

- Drag and drop or browse to load spreadsheets
- Upload multiple JPEG, PNG, WebP, or GIF images for multimodal inference
- Create one output row per image with `filename` and `response` columns
- Show preview-only image thumbnails for cross-referencing model output
- Read CSV, TSV, XLSX, XLS, XLSM, XLSB, ODS, and HTML table files
- Preview all loaded rows in a paginated table
- Select which columns are sent to the model
- Reusable system prompt presets, plus optional install-specific custom presets
- Prompt templates with useful row placeholders
- Save and reload the non-secret inference session, including config, prompts, preset choices, and selected input columns, as a versioned JSON bundle
- Drag and drop that JSON bundle anywhere in the Inference panel to restore the full session at once
- Automatic preset-driven column selection when presets define exact header matches
- Fetch and choose models from the configured `/v1/models` endpoint
- Configure base URL, endpoint, API key, timeout, temperature, max output tokens, retries, reasoning effort, and row limits
- Run rows one by one with streaming support for the Responses API
- Capture live prompt text, reasoning/thinking text, final response text, and per-row log history
- Pause, resume, abort the active request, cancel, or stop the run on the first row error
- Track token usage, byte counts, and row timing when the endpoint returns usage data
- Review the generated `response` column in the preview before exporting
- Clear generated output and rerun from scratch
- Export the spreadsheet with the `response` column preserved in CSV, TSV, XLSX, XLS, XLSM, XLSB, ODS, or HTML format
- Escape formula-like values in CSV and TSV exports to reduce spreadsheet formula injection risk
- Load defaults from Vite environment variables or the in-app `Use env` button

## How It Works

1. Load a spreadsheet or select one or more images.
2. Choose one or more input columns. Image batches select `filename` automatically.
3. Pick a system prompt preset or write your own prompt.
4. Pick a prompt template.
5. Set the endpoint and model.
6. Start processing.

Each row is sent independently. For image batches, the corresponding image is attached to that row's prompt. The app updates the preview table as results arrive and keeps the latest response in the `response` column.

## Image Batch Inference

Use **Select images** or drop a group of supported images into the Input panel. Each accepted image becomes one row, and the downloaded CSV has this shape:

```csv
filename,response
photo-001.jpg,Model output for the first image
photo-002.png,Model output for the second image
```

The Preview table adds an **Image preview** column with a thumbnail for visual cross-reference. Thumbnail URLs and image data are kept separately from row data, so they are never included in CSV or spreadsheet exports.

Image batches support JPEG, PNG, WebP, and GIF files up to 20 MB each. They require a vision-capable model and either the `responses` or `chat/completions` endpoint. The legacy `completions` endpoint cannot carry image input. Because the standard `/v1/models` response does not consistently advertise vision capabilities, confirm that the selected model supports images; the app will display the provider's error if it does not.

## Environment

Copy `.env.example` to `.env.local` and adjust the values as needed.

```env
VITE_LLM_BASE_URL=http://127.0.0.1:1234
VITE_LLM_ENDPOINT=completions
VITE_LLM_MODEL=
VITE_LLM_TIMEOUT_MS=120000
```

Notes:

- The app can talk to `responses`, `chat/completions`, or `completions`.
- The default base URL is `http://127.0.0.1:1234`.
- If no model is set, you can refresh models from the UI and pick one from the returned list.
- Model discovery is manual so editing a URL or API key never sends partial configuration automatically.
- The browser connects directly to the configured endpoint, which must allow requests from the app's origin through its CORS policy.

### API key security

Vite exposes every `VITE_*` value to browser code, so API keys are deliberately not supported through Vite environment variables. Enter a local development key at runtime in the UI. For remote deployments, keep provider credentials in a server-side proxy or worker secret instead.

Local `.env` files are ignored by git, but their values are still present in the client bundle. API keys entered in the UI are kept only in the current page state. Saved session bundles exclude the API key, and loading a session clears any key associated with the previous endpoint.

## Run

```bash
pnpm install
pnpm dev
```

## Build

```bash
pnpm build
pnpm preview
```

## Prompt Presets

Built-in system prompt presets live in [`src/data/presets.ts`](src/data/presets.ts).

Current built-ins include:

- Expense category
- Contact cleanup note
- Product description
- Address format check
- Event attendee tag
- Image description
- Blank

Each preset can optionally define `columnHeadingSelectors`. When present, the app:

- Marks the preset with `[columns]`
- Shows a warning chip in the UI
- Auto-selects matching spreadsheet columns by exact header name after the preset is chosen or after a spreadsheet is loaded

## Custom Presets

For install-specific presets, create [`src/data/presets_custom.ts`](src/data/presets_custom.ts). This file is ignored by git and is loaded automatically when present.

Export `SYSTEM_PROMPT_PRESETS` from it:

```ts
import type { PromptPreset } from "../types";

export const SYSTEM_PROMPT_PRESETS: PromptPreset[] = [
  {
    id: "developer-ticket-summary",
    label: "Developer ticket summary",
    value:
      "Summarise the selected issue or bug report for a developer. Include the likely user impact and the next useful investigation step in one concise sentence.",
    columnHeadingSelectors: ["Title", "Description", "Steps to Reproduce"],
  },
];
```

Custom presets with the same `id` replace built-ins. New IDs are appended to the preset list.

See [`src/data/presets_custom.example.ts`](src/data/presets_custom.example.ts) for a copyable example.

## Prompt Template Tokens

The prompt template supports these tokens:

- `{{selected_labelled}}`
- `{{selected_joined}}`
- `{{selected_json}}`
- `{{all_labelled}}`
- `{{all_json}}`
- `{{selected_columns}}`
- `{{all_columns}}`
- `{{row.ColumnName}}`

## Session Bundle Export

The Inference panel includes `Save session` and `Load session` actions for the current inference state.

- `Save session` writes the current non-secret inference config, system prompt, prompt template, preset selections, and selected input columns to a versioned JSON file. It never writes the API key.
- `Load session` restores the saved inference state.
- Dropping the JSON file anywhere in the Inference panel loads the full session together. Hover over `Load session` for a reminder.
- The prompt template may be empty; in that case the app sends an empty user prompt.
- Press `Ctrl+Enter` to start or resume a run whenever the Start button is enabled.

The loader accepts older prompt-only exports that still contain `systemPrompt` and `promptTemplate` at the top level, ignores unknown extra fields for forward compatibility, and shows detailed error messages when the file is invalid or incomplete.

## Notes

- Processing is strictly one row at a time.
- The app reuses an existing `response` column if the input spreadsheet already has one.
- Streaming is attempted first for the Responses API and falls back to a synchronous request if streaming fails.
- Cancelling a run aborts the current network request and prevents stale callbacks from modifying a subsequently loaded spreadsheet.
- Reasoning/thinking output is displayed when the endpoint returns it, but only the final answer is written to the spreadsheet.
- Preview mode paginates the full loaded sheet in groups of 100 rows, and export includes every loaded row.
- Import and export operate on tabular cell values. Workbook formulas, macros, formatting, metadata, and additional worksheets are not preserved; exported workbook formats contain one new `Processed` worksheet.
