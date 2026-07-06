# Task: Wire up the Anthropic API key and get the parsing agent green

## Context
I have an Anthropic API account with ~20 credits of prepaid balance. I want the
Anthropic API connected to the **parsing agent** in this project, and I want the
full test suite passing with no bugs.

## Do NOT do
- Do **not** hardcode the API key anywhere in source or commit it.
- Do **not** print the key to logs or terminal output.

## Steps

### 1. Connect the API key
- Read the key from the environment variable `ANTHROPIC_API_KEY`
  (I will export it in my shell / put it in `.env`).
- If there's no `.env`, create one from `.env.example` and add
  `ANTHROPIC_API_KEY=` as a placeholder. Make sure `.env` is in `.gitignore`.
- Verify the key loads at runtime — add a quick startup check that fails
  loudly with a clear message if the key is missing.
- Do a single cheap sanity call to the Anthropic API to confirm the key and
  credits work (e.g. a minimal `messages` request). Report back whether it
  succeeded. Do not burn credits beyond this one check.

### 2. Wire the key into the parsing agent
- Find the parsing agent in the codebase (search for "parse", "parser",
  "parsing agent", agent config, etc.).
- Make the parsing agent use the Anthropic client configured with
  `ANTHROPIC_API_KEY`.
- Confirm model name and client setup are current and correct.
- Keep config centralized — one place that reads the env var, not scattered
  `os.getenv` calls.

### 3. Run tests until they pass
- Locate the test suite and the command to run it (check `package.json`,
  `pyproject.toml`, `Makefile`, README, etc.).
- Run **all** tests.
- For every failure: read the error, find the root cause, fix the actual bug
  (not the test), and re-run.
- Repeat until the entire suite passes with zero failures and zero errors.
- If a test genuinely needs live API access, mock the Anthropic call so tests
  don't spend credits — only the one sanity check in Step 1 should hit the real API.

### 4. Report
When done, tell me:
- Confirmation the key is connected and the sanity call worked.
- Where/how the parsing agent now uses the key.
- Final test results (X passed / 0 failed) and the command to reproduce.
- A list of every bug you fixed and how.

## Guardrails
- Ask me before installing new dependencies or changing the public API of the
  parsing agent.
- Minimize API calls to protect my credit balance.
- Stop and ask if anything is ambiguous rather than guessing.
