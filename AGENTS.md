# AGENT rules

- Do not run `pnpm dev`, the dev server should already be running in the background. Assume that it is.
- Always use `pnpm` instead of `npm` or `yarn` to manage dependencies.
- When editing code and making UI changes, ensure that the UI remains user-friendly and intuitive, and is consistent with the overall design of the application.
- When finishing an edit, end with a ready-to-use commit message that describes only the current uncommitted changes relative to `HEAD`. Include staged changes. Never include work already present in the latest commit, prior commits, the last push, or earlier parts of the conversation.
- If you need to run smoke tests, use your in-app browser at URL <http://127.0.0.1:5173/>. Do not use other tools e.g Playwright. You do not need to run such tests all the time, if you feel your edit is basic, you can skip such testing.
- Always write well commented code. Do not delete existing comments or code unless it is necessary to fix a bug or improve readability.
- Your code must be high quality for clarity, readability, and maintainability
- Follow coding best practices, idiomatic usage, proper abstraction, modularity and good security.
- Use modern CSS features, avoid repeating code by using CSS variables.

After making edits

- Run `pnpm lint` to check for linting errors and fix them if necessary.
- Run `pnpm build` to build the project and ensure there are no type errors.
- If possible, you can run those above as a one liner comaptible with the operating system's terminal to save time.
