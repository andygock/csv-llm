# CSV LLM Processor

CSV LLM Processor is a browser-based tool for applying an OpenAI-compatible LLM to spreadsheet rows or batches of images. It builds a prompt for each row and writes the model's output to a `response` column for preview and export.

## Features

- Import CSV, TSV/TXT, XLSX, XLS, XLSM, XLSB, ODS/FODS, and HTML tables
- Process JPEG, PNG, WebP, and GIF image batches with vision-capable models
- Choose which columns are included in each prompt
- Use editable system-prompt and prompt-format presets
- Connect to `responses`, `chat/completions`, or legacy `completions` endpoints
- Configure the model, temperature, output limit, reasoning effort, retries, timeout, and row limit
- Process rows sequentially with pause, resume, cancel, progress, logs, and usage statistics
- Regenerate individual responses after a run
- Save and restore non-secret inference settings as a JSON session file
- Export results as CSV, TSV, XLSX, XLS, XLSM, XLSB, ODS, or HTML

## Getting Started

```bash
pnpm install
pnpm dev
```

Then open the local URL shown by Vite.

To create and preview a production build:

```bash
pnpm build
pnpm preview
```

## Usage

1. Load a spreadsheet or select one or more images.
2. Choose the columns to include in the prompt.
3. Select or edit the system prompt and prompt template.
4. Configure the base URL, endpoint, model, and optional API key.
5. Start processing. You can also press `Ctrl+Enter`.
6. Review the `response` column and download the result.

Rows are processed one at a time in their original order. Starting a new run clears existing response values. Image batches create one row per image and attach the corresponding image to that row's request.

## Configuration

Copy `.env.example` to `.env.local` to change the defaults:

```env
VITE_LLM_BASE_URL=http://127.0.0.1:1234
VITE_LLM_ENDPOINT=responses
VITE_LLM_MODEL=
VITE_LLM_TIMEOUT_MS=120000
```

The default endpoint is `responses`, and the default base URL is `http://127.0.0.1:1234`. Models can be entered manually or loaded from the configured `/v1/models` endpoint.

The browser connects directly to the LLM endpoint, so the server must allow requests from the app's origin through CORS.

### API keys

Do not place API keys in `VITE_*` environment variables because Vite exposes them to browser code. Enter local development keys in the UI. For a remote deployment, use a server-side proxy or worker secret.

API keys remain in page state and are excluded from saved session files.

## Image Batches

Image batches support JPEG, PNG, WebP, and GIF files up to 20 MB each. They require a vision-capable model and either the `responses` or `chat/completions` endpoint.

Each image produces a row containing `filename` and `response`. Preview thumbnails and image data are not included in exports.

## Prompt Templates

Prompt templates support the following placeholders:

- `{{selected_labelled}}`: selected fields as `Field: value` lines
- `{{selected_joined}}`: selected fields joined on one line
- `{{selected_json}}`: selected fields as JSON
- `{{all_labelled}}`: all fields as `Field: value` lines
- `{{all_json}}`: the complete row as JSON
- `{{selected_columns}}`: selected column names
- `{{all_columns}}`: all column names
- `{{row.ColumnName}}` or `{{ColumnName}}`: a specific column value

## Custom System-Prompt Presets

Built-in presets are defined in [`src/data/presets.ts`](src/data/presets.ts). For install-specific presets, copy [`src/data/presets_custom.example.ts`](src/data/presets_custom.example.ts) to `src/data/presets_custom.ts` and export `SYSTEM_PROMPT_PRESETS`.

Presets may include `columnHeadingSelectors` to select matching spreadsheet columns automatically. A custom preset with the same `id` as a built-in preset replaces it.

## Limitations

- Spreadsheet import reads only the first worksheet.
- Workbook formulas, macros, formatting, metadata, and additional worksheets are not preserved.
- Workbook exports contain a new worksheet named `Processed`.
- Processing is sequential rather than concurrent.
