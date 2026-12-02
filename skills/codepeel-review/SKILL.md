---
name: codepeel-review
description: Run an AI code review and fix workflow on staged, unstaged, or branch diffs using the CodePeel MCP server. Use whenever the user asks to review their changes, check a diff before committing or opening a PR, run a pre-commit review, or fix issues found by CodePeel, even if they don't mention MCP by name.
---

# CodePeel Review & Fix Workflow

Review local git changes with CodePeel MCP before committing or pushing, and turn confirmed findings into verified fixes.

## Prerequisites (If CodePeel MCP Is Not Installed)
- If CodePeel MCP tools (`review_code`, `fix_code`, `check_credits`) are unavailable or fail authentication:
  - Ask the user for a `CODEPEEL_TOKEN` (generated at `https://www.codepeel.com/app/settings?tab=api-tokens`) if not already provided in env or config.
  - Install and configure the `codepeel` MCP server directly using your platform's native MCP setup (for example `claude mcp add codepeel --env CODEPEEL_TOKEN=<token> -- npx -y @codepeelai/codepeel`, or adding `"codepeel": { "command": "npx", "args": ["-y", "@codepeelai/codepeel"], "env": { "CODEPEEL_TOKEN": "<token>" } }` under `mcpServers` in your client's MCP config).
  - Prompt the user to reload/restart the client if required for the new MCP tools to appear, then resume the workflow.

## Workflow

### 1. Gather the diff and repo identifier
- Collect the unified diff:
  - Staged changes: `git diff --cached`
  - Unstaged changes: `git diff`
  - Branch vs base: `git diff <base>...HEAD`
- Resolve `repo` as `owner/name` from `git remote get-url origin` (for example `acme/api`). Pass `owner/name` rather than a bare repo name so team-plan coverage resolves properly.
- Keep `diff` under 500 KB and at least 10 characters. If a diff exceeds 500 KB, split by directory or exclude lockfiles and generated build artifacts (`package-lock.json`, `dist/`, `*.min.js`).

### 2. Check allowance if uncertain
- Call `check_credits` (no arguments) when the user asks about remaining quota or before running multiple large passes. `check_credits` does not consume a review.
- If the account has 0 reviews remaining, report the plan status and reset date instead of calling `review_code`.

### 3. Run `review_code`
- Call `review_code` with `{ diff, repo }`.
- Group returned findings by severity (`critical`, `high`, `medium`, `low`), preserving exact file paths and line numbers.
- Separate confirmed bugs and security flaws from optional suggestions.

### 4. Generate or apply fixes with `fix_code`
- For each `critical` or `high` finding (and any `medium` finding the user wants fixed):
  - Call `fix_code` with `{ file, issue, problemCode, line, severity }`.
  - Inspect the generated patch against surrounding callers and types before editing the file.
- Use `ask_codepeel` with `{ question, diff }` only when a finding's root cause or architectural trade-off needs clarification.

### 5. Verify before finishing
- After applying any fix, run the project's type-check or relevant test suite and report only observed results.
- Summarize findings fixed, findings intentionally skipped, and remaining review allowance if checked.
