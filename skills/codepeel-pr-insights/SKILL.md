---
name: codepeel-pr-insights
description: Query saved CodePeel pull request reviews, search findings across repos, and generate team or repository review analytics using CodePeel MCP. Use whenever the user asks about past PR reviews, recurring bugs, open critical findings, team member review activity, or CodePeel usage analytics.
---

# CodePeel PR Insights & Analytics

Read saved CodePeel PR review history, filter findings across repositories, and summarize team or repo quality trends without consuming review credits. All history tools are read-only.

## Workflow

### 1. Resolve the workspace first
- Call `list_workspaces` (no arguments) to discover `personal` and any `team:<installationId>` workspaces along with the user's role.
- For team queries, call `list_team_members` with `{ workspaceId: "team:<installationId>" }` to resolve member IDs. Pending or removed members cannot access team data.

### 2. Choose the right read-only query
- **Recent or filtered PR runs:** Call `search_reviews` with `workspaceId` (default `personal`) and optional `memberId`, `repo`, `prNumber`, `status` (`received`, `processing`, `generating`, `success`, `skipped`, `error`), `severity` (`critical`, `high`, `medium`, `low`, `none`), `from`/`to` ISO dates, `limit` (1–50), and `cursor` (`nextCursor` from previous page).
- **Full findings for one PR review:** Call `get_review` with `{ workspaceId, reviewId }` (include `memberId` returned by `search_reviews` for team reviews).
- **Cross-PR bug/security search:** Call `search_findings` with `workspaceId` plus optional `type`, `file`, `findingSeverity` (`critical`, `high`, `medium`, `low`), and date filters.
- **Aggregate trends (up to 90 days):** Call `get_review_analytics` with `workspaceId`, optional `groupBy` (`member` or `repo`), and `from`/`to` dates.

### 3. Handle scan caps and status semantics accurately
- If `search_reviews` or `search_findings` returns `scanLimitReached: true`, or `get_review_analytics` returns `complete: false`, narrow the `from`/`to` date window and re-run instead of presenting partial counts as complete totals.
- Review `status` reflects CodePeel processing state, not whether the GitHub PR was merged or whether a finding was later fixed. State this clearly when summarizing open issues.
