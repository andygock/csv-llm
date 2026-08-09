export const inferenceHelp = {
  baseUrl: (
    <>
      <p>
        The exact API prefix for the LLM server, for example{" "}
        <code>http://127.0.0.1:1234/v1</code>.
      </p>
      <p>
        Include the provider&apos;s complete versioned path, such as{" "}
        <code>/v1</code> or <code>/v1/openai</code>. The app does not add one
        automatically.
      </p>
    </>
  ),
  endpoint: (
    <>
      <p>Selects which API shape the app should call.</p>
      <p>
        <strong>Responses</strong> is the current default and supports text and
        image requests.
      </p>
      <p>
        <strong>Chat Completions</strong> is the older message-based API for
        servers that expect a <code>messages</code> array.
      </p>
      <p>
        <strong>Completions</strong> is the legacy prompt-based API for older
        instruct-style models.
      </p>
    </>
  ),
  model: (
    <>
      <p>The exact model identifier exposed by the provider.</p>
      <p>Refresh the model list when the server supports discovery.</p>
    </>
  ),
  apiKey: (
    <>
      <p>Optional authentication token used when the server requires one.</p>
      <p>Leave this blank when your endpoint does not need authorization.</p>
    </>
  ),
  timeoutMs: (
    <>
      <p>How long to wait for each request before treating it as failed.</p>
      <p>Increase this if your model is slow to respond.</p>
    </>
  ),
  temperature: (
    <>
      <p>Controls how random the output is.</p>
      <p>Lower values are more deterministic. Higher values are more varied.</p>
    </>
  ),
  maxOutputTokens: (
    <>
      <p>Caps the number of tokens the model can generate in one response.</p>
      <p>Raise this when your rows need longer answers.</p>
    </>
  ),
  reasoningEffort: (
    <>
      <p>Hints how much reasoning effort a compatible endpoint should use.</p>
      <p>Some providers ignore this setting entirely.</p>
    </>
  ),
  maxRetries: (
    <>
      <p>How many extra attempts to make after transient failures.</p>
      <p>Authentication and invalid-payload errors are not retried.</p>
    </>
  ),
  stopOnError: (
    <>
      <p>Stops the whole run as soon as one row fails.</p>
      <p>Turn this off to continue processing later rows.</p>
    </>
  ),
  limitRows: (
    <>
      <p>Runs only the first few rows instead of the whole file.</p>
      <p>Use this to test prompt changes before processing everything.</p>
    </>
  ),
} as const;
