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

Prerequisites:

- Node.js `^20.19.0` or `>=22.12.0`
- pnpm 11 or newer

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

To run the project checks:

```bash
pnpm lint
pnpm test
pnpm format:check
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
VITE_LLM_BASE_URL=http://127.0.0.1:1234/v1
VITE_LLM_ENDPOINT=responses
VITE_LLM_MODEL=
VITE_LLM_TIMEOUT_MS=120000
```

The default endpoint is `responses`, and the default API base URL is `http://127.0.0.1:1234/v1`. The base URL is the exact prefix to which the app appends `models`, `responses`, `chat/completions`, or `completions`. Include the provider's complete versioned path; the app does not add `/v1` automatically.

Examples:

| Provider     | API base URL                              |
| ------------ | ----------------------------------------- |
| OpenAI       | `https://api.openai.com/v1`              |
| Groq         | `https://api.groq.com/openai/v1`         |
| Together AI  | `https://api.together.ai/v1`             |
| DeepSeek     | `https://api.deepseek.com`               |
| OpenRouter   | `https://openrouter.ai/api/v1`           |
| Fireworks AI | `https://api.fireworks.ai/inference/v1`  |
| Mistral AI   | `https://api.mistral.ai/v1`              |
| Ollama       | `http://localhost:11434/v1`              |
| DeepInfra    | `https://api.deepinfra.com/v1/openai`    |
| LM Studio    | `http://127.0.0.1:1234/v1`               |

These provider URLs are based on their official OpenAI-compatibility documentation: [Groq](https://console.groq.com/docs/openai), [Together AI](https://docs.together.ai/docs/inference/openai-compatibility), [DeepSeek](https://api-docs.deepseek.com/guides/tool_calls), [OpenRouter](https://openrouter.ai/docs/quickstart), [Fireworks AI](https://docs.fireworks.ai/tools-sdks/openai-compatibility), [Mistral AI](https://docs.mistral.ai/resources/migration-guides), and [Ollama](https://docs.ollama.com/api/openai-compatibility).

For example, loading models with the DeepInfra base URL requests `https://api.deepinfra.com/v1/openai/models`. Existing environment variables, saved URLs, or session files that contain only a server root must be updated to include their API prefix.

### CORS

The browser connects directly to the configured LLM API; the static app does not proxy requests. When the app and API use different origins, the API must handle `OPTIONS` preflight requests and allow the app's origin, the `GET` and `POST` methods, and the `Content-Type` and `Authorization` request headers. A typical API response includes:

```http
Access-Control-Allow-Origin: https://your-app.example
Access-Control-Allow-Methods: GET, POST, OPTIONS
Access-Control-Allow-Headers: Content-Type, Authorization
```

Using `Access-Control-Allow-Origin: *` is also possible for requests without browser credentials such as cookies, although allowing only the deployed app's origin is more restrictive. CORS must be configured on the API or a server-side proxy; it cannot be bypassed in this browser app.

For a locally running API such as LM Studio, enable its CORS option and allow any browser local-network permission prompt. A production HTTPS deployment should use an HTTPS API. Loopback URLs such as `http://127.0.0.1` receive special treatment in many browsers, but local-network and mixed-content behavior varies by browser.

### API keys

Do not place API keys in `VITE_*` environment variables because Vite exposes them to browser code. Enter local development keys in the UI. For a remote deployment, use a server-side proxy or worker secret.

API keys remain in page state and are excluded from saved session files.

Spreadsheet cells, prompts, and attached images are sent directly from the browser to the configured base URL. Only use an endpoint that you trust with that data.

## Image Batches

Image batches support JPEG, PNG, WebP, and GIF files up to 20 MB each, with a maximum of 50 images and 200 MB total per batch. They require a vision-capable model and either the `responses` or `chat/completions` endpoint. Spreadsheet files are limited to 100 MB.

Each image produces a row containing `filename` and `response`. Preview thumbnails and image data are not included in exports.

Responses requests use streaming on their first attempt. If streaming fails with a transient error and retries are enabled, the next retry uses a non-streaming request; this can represent additional billable model work. Authentication and other non-transient HTTP errors are not retried.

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

## Browser Support

Use a current version of Chrome, Edge, Firefox, or Safari with support for ES2022, `ReadableStream`, `TextEncoder`, and the File API.

## Cloudflare Deployment

The included `wrangler.jsonc` publishes the production `dist` directory as static assets:

```bash
pnpm build
pnpm dlx wrangler deploy
```

For public deployments, do not embed API keys in `VITE_*` variables. Put credentials behind a server-side proxy or Worker secret.
