# CSV LLM Processor

Dense desktop Vite + React + TypeScript SPA for local row-by-row CSV inference against LM Studio or another OpenAI-compatible local endpoint.

## Features

- Drag and drop CSV with headers
- Preview rows in a compact table
- Select which columns are sent to the model
- Configurable system prompt and input prompt template
- Prompt presets included
- Row-by-row processing with retries and useful error reporting
- Displays live prompt, captured thinking output, final response, and log history
- Editable `response` column before export
- Downloads the original CSV with an added `response` column
- Reads defaults from `.env.local`, but can be changed in the UI

## Environment

Create `.env.local` from `.env.example`.

```env
VITE_LLM_BASE_URL=http://127.0.0.1:1234
VITE_LLM_ENDPOINT=responses
VITE_LLM_MODEL=
VITE_LLM_API_KEY=
VITE_LLM_TIMEOUT_MS=120000
```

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

## Notes

- Default target is local LM Studio at `http://127.0.0.1:1234`.
- The app can call `responses`, `chat/completions`, or `completions`.
- Captured thinking output is shown in the UI when the endpoint returns it, but only the final answer is written to the `response` column.
- Processing is strictly one row at a time.
- If the source CSV already contains `response`, the app reuses that column rather than creating a duplicate.
