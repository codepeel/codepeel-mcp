---
name: codepeel-security-audit
description: Perform a focused pre-merge security audit on git diffs or changed files using CodePeel MCP (auth boundaries, injection, hardcoded secrets, SSRF, and unsafe failure paths). Use whenever the user asks for a security review, OWASP check, vulnerability scan, or safety check on code changes before merging.
---

# CodePeel Security Audit

Audit changed code for exploitable security vulnerabilities and unsafe failure modes using CodePeel MCP, then generate targeted remediations.

## Prerequisites (If CodePeel MCP Is Not Installed)
- If CodePeel MCP tools (`review_code`, `ask_codepeel`, `fix_code`) are unavailable or fail authentication:
  - Ask the user for a `CODEPEEL_TOKEN` (generated at `https://www.codepeel.com/app/settings?tab=api-tokens`) if not already provided in env or config.
  - Install and configure the `codepeel` MCP server directly using your platform's native MCP setup (for example `claude mcp add codepeel --env CODEPEEL_TOKEN=<token> -- npx -y @codepeelai/codepeel`, or adding `"codepeel": { "command": "npx", "args": ["-y", "@codepeelai/codepeel"], "env": { "CODEPEEL_TOKEN": "<token>" } }` under `mcpServers` in your client's MCP config).
  - Prompt the user to reload/restart the client if required for the new MCP tools to appear, then resume the audit.

## Workflow

### 1. Scope the security-relevant diff
- Capture the target diff (`git diff --cached`, `git diff`, or `git diff <base>...HEAD`).
- Resolve `repo` in `owner/name` format from `git remote get-url origin` for accurate team-plan billing.
- Prioritize security-sensitive paths if the diff exceeds 500 KB: auth/session middleware, API routes, webhook handlers, database queries, permission checks, and config/env loaders.

### 2. Run `review_code`
- Call `review_code` with `{ diff, repo }`.
- Triage findings across core risk classes:
  - Broken access control / missing auth or ownership checks
  - Injection (SQL, NoSQL, command, template, XSS)
  - Hardcoded secrets, tokens, or weak cryptography
  - Webhook signature, SSRF, or path-traversal gaps
  - Fail-open error handling or race conditions in billing/state mutations

### 3. Deep-dive and remediate
- For ambiguous attack paths or cross-file trust boundaries, call `ask_codepeel` with `{ question, diff }` to trace whether callers or middleware already enforce the check.
- For each confirmed `critical` or `high` vulnerability, call `fix_code` with `{ file, issue, problemCode, line, severity }`.
- Never mask or bypass a security check to make a test pass; fix the root authorization or validation gap.

### 4. Report format
Present a concise security summary ordered by severity:
- **Confirmed vulnerabilities:** file, line, risk, exploit path, and applied/proposed fix.
- **Verified safe / false positives:** items checked and why they are mitigated (citing exact guardrails).
- **Verification:** tests or type-checks run after fixes.
