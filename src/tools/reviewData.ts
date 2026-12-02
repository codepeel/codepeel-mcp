import { handleApiError } from './shared.js';

export type ReviewDataTool =
  | 'list_workspaces'
  | 'list_team_members'
  | 'search_reviews'
  | 'get_review'
  | 'search_findings'
  | 'get_review_analytics';

export async function callReviewData(apiBase: string, token: string, tool: ReviewDataTool, args: unknown) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  let response: Response;
  try {
    response = await fetch(`${apiBase}/mcp/review-data`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool, args }),
      signal: controller.signal,
    });
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      return { content: [{ type: 'text' as const, text: 'Review data request timed out. Narrow the date range or filters.' }], isError: true };
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  const result = await response.json().catch(() => ({ error: response.statusText }));
  if (!response.ok) return handleApiError(response.status, result);
  return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
}
