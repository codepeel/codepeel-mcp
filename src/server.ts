import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListPromptsRequestSchema,
  GetPromptRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { reviewCode } from './tools/review.js';
import { generateFix } from './tools/fix.js';
import { askCodePeel } from './tools/chat.js';
import { checkCredits } from './tools/credits.js';
import { callReviewData } from './tools/reviewData.js';
import {
  ReviewCodeArgsSchema, FixCodeArgsSchema, AskCodePeelArgsSchema, CheckCreditsArgsSchema,
  ListWorkspacesArgsSchema, ListTeamMembersArgsSchema, SearchReviewsArgsSchema,
  GetReviewArgsSchema, SearchFindingsArgsSchema, GetReviewAnalyticsArgsSchema,
} from './validation.js';
import { OAuthManager } from './auth.js';

/** Read version from package.json at runtime */
function getVersion(): string {
  try {
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = dirname(__filename);
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf-8'));
    return pkg.version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

const SERVER_INSTRUCTIONS = `You are the CodePeel MCP server. You provide AI code review tools that help developers catch bugs, security issues, and bad patterns.

Best practices for using CodePeel tools:
- Use review_code to check diffs before committing code. Always review your own generated code before presenting it.
- Use fix_code when review_code identifies a specific issue and you need a concrete fix.
- Use ask_codepeel for architecture questions or when you need deeper analysis.
- Use check_credits (free) before expensive review calls if you're unsure about quota.
- Use list_workspaces before querying review history. Team owners and admins can inspect team reviews; members can inspect their own.
- Use search_reviews to find records, then get_review for full findings. Search results are review runs, not necessarily unique PRs.
- Stored findings are reports, not proof that an issue remains unresolved. Review status is not live GitHub PR status.
- For large changesets, review file-by-file rather than sending a massive diff.
- Always apply fixes in context — adapt the suggested fix to match surrounding code style.`;

const PROMPTS = [
  {
    name: 'review-staged-changes',
    description: 'Review staged git changes before committing. Runs git diff --cached and passes the output to review_code.',
    arguments: [],
  },
  {
    name: 'security-audit',
    description: 'Perform a security-focused review of a diff. Asks review_code to focus on vulnerabilities, injection risks, secrets exposure, and auth issues.',
    arguments: [],
  },
  {
    name: 'explain-and-fix',
    description: 'Review code, explain each finding in detail, and generate fixes for all issues found.',
    arguments: [
      {
        name: 'language',
        description: 'Programming language of the code being reviewed (e.g. "TypeScript", "Python").',
        required: false,
      },
    ],
  },
];

const workspaceId = { type: 'string', description: 'Workspace ID from list_workspaces, or personal (default).' };
const reviewFilterProperties = {
  workspaceId,
  memberId: { type: 'string', description: 'CodePeel member ID from list_team_members. Owners/admins may filter team reviews; members can only see their own.' },
  repo: { type: 'string', description: 'Exact owner/repository name.' },
  prNumber: { type: 'integer', description: 'GitHub pull request number.' },
  status: { type: 'string', enum: ['received', 'processing', 'generating', 'success', 'skipped', 'error'] },
  severity: { type: 'string', enum: ['critical', 'high', 'medium', 'low', 'none'], description: 'Overall review severity.' },
  from: { type: 'string', description: 'Inclusive ISO date or timestamp.' },
  to: { type: 'string', description: 'Inclusive ISO date or timestamp.' },
  limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Maximum results per page, default 20.' },
  cursor: { type: 'string', description: 'Opaque nextCursor from the previous page.' },
};

const reviewDataTools = [
  {
    name: 'list_workspaces',
    description: 'List personal and currently accessible CodePeel team workspaces, with your role and known repositories. Read-only and does not use review credits.',
    inputSchema: { type: 'object' as const, properties: {} },
  },
  {
    name: 'list_team_members',
    description: 'List active seated members of an accessible team. Use the returned member ID to filter team reviews.',
    inputSchema: { type: 'object' as const, properties: { workspaceId }, required: ['workspaceId'] },
  },
  {
    name: 'search_reviews',
    description: 'Search saved CodePeel PR review runs with filters and pagination. Team owners/admins see team reviews; members see their own. Results are not live GitHub PR state.',
    inputSchema: { type: 'object' as const, properties: reviewFilterProperties },
  },
  {
    name: 'get_review',
    description: 'Get one saved PR review with findings. For a team review, pass both reviewId and memberId returned by search_reviews.',
    inputSchema: { type: 'object' as const, properties: { workspaceId, reviewId: { type: 'string' }, memberId: { type: 'string' } }, required: ['reviewId'] },
  },
  {
    name: 'search_findings',
    description: 'Search reported findings across saved PR reviews. A finding may already be fixed; this tool does not determine resolution state.',
    inputSchema: { type: 'object' as const, properties: {
      ...reviewFilterProperties,
      findingSeverity: { type: 'string', enum: ['critical', 'high', 'medium', 'low'], description: 'Severity of the individual finding.' },
      type: { type: 'string', description: 'Exact finding type, such as security or bug.' },
      file: { type: 'string', description: 'File path substring.' },
    } },
  },
  {
    name: 'get_review_analytics',
    description: 'Get review-run, unique PR, finding, and failure counts grouped by member or repository for at most 90 days. Reports complete=false if the scan cap is reached.',
    inputSchema: { type: 'object' as const, properties: {
      workspaceId,
      memberId: { type: 'string' }, repo: { type: 'string' },
      from: { type: 'string', description: 'ISO date or timestamp; default 30 days ago.' },
      to: { type: 'string', description: 'ISO date or timestamp; default now.' },
      groupBy: { type: 'string', enum: ['member', 'repo'], description: 'Default member.' },
    } },
  },
];

export function startServer() {
  const version = getVersion();
  const API_BASE = process.env.CODEPEEL_API_URL || 'https://www.codepeel.com/api';
  const REVIEW_BASE = process.env.CODEPEEL_REVIEW_URL || 'https://us-central1-codepeel.cloudfunctions.net/ideReview';
  const authManager = new OAuthManager(API_BASE.replace('/api', ''));

  const server = new Server(
    { name: 'codepeel', version },
    {
      capabilities: {
        tools: {},
        prompts: {},
      },
      instructions: SERVER_INSTRUCTIONS,
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: 'review_code',
        description: 'Review code changes for bugs, security issues, and best practice violations. Pass a unified diff or file contents. Returns findings with severity, explanation, and suggested fixes.',
        inputSchema: {
          type: 'object' as const,
          properties: {
            diff: {
              type: 'string',
              description: 'Unified diff of code changes to review. Use `git diff` output or construct manually.',
            },
            repo: {
              type: 'string',
              description: 'Repository as owner/name (e.g. "acme/my-app"). Required for correct team-plan billing — bare repo names cannot resolve team coverage.',
              default: 'local',
            },
          },
          required: ['diff'],
        },
      },
      {
        name: 'fix_code',
        description: 'Generate a fix for a specific code issue. Provide the file path, problem description, and optionally the problematic code snippet.',
        inputSchema: {
          type: 'object' as const,
          properties: {
            file: {
              type: 'string',
              description: 'File path where the issue exists.',
            },
            issue: {
              type: 'string',
              description: 'Description of the issue to fix.',
            },
            problemCode: {
              type: 'string',
              description: 'The problematic code snippet.',
            },
            line: {
              type: 'number',
              description: 'Line number where the issue is.',
            },
            severity: {
              type: 'string',
              enum: ['critical', 'high', 'medium', 'low'],
              description: 'Severity of the issue.',
              default: 'medium',
            },
          },
          required: ['file', 'issue'],
        },
      },
      {
        name: 'ask_codepeel',
        description: 'Ask CodePeel a question about code. Can analyze code patterns, explain issues, suggest improvements, or answer architecture questions. Optionally provide a diff for context.',
        inputSchema: {
          type: 'object' as const,
          properties: {
            question: {
              type: 'string',
              description: 'Your question about the code.',
            },
            diff: {
              type: 'string',
              description: 'Optional diff or code context to analyze.',
            },
          },
          required: ['question'],
        },
      },
      {
        name: 'check_credits',
        description: 'Check your CodePeel account balance, plan tier, and usage for the current billing period.',
        inputSchema: {
          type: 'object' as const,
          properties: {},
        },
      },
      ...reviewDataTools,
    ],
  }));

  server.setRequestHandler(ListPromptsRequestSchema, async () => ({
    prompts: PROMPTS,
  }));

  server.setRequestHandler(GetPromptRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    if (name === 'review-staged-changes') {
      return {
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: 'Review my staged changes before I commit them.\n\n1. Run `git diff --cached` to get the staged diff\n2. Pass the diff to the `review_code` tool with the repo name\n3. Report all findings and suggest fixes for any issues\n\nFocus on bugs, security vulnerabilities, and logic errors that could break production.',
            },
          },
        ],
      };
    }

    if (name === 'security-audit') {
      return {
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: 'Perform a security-focused code review.\n\n1. Get the current diff with `git diff` (or `git diff --cached` for staged)\n2. Pass it to the `review_code` tool\n3. For each finding, evaluate the security impact — prioritize:\n   - Injection vulnerabilities (SQL, XSS, command injection)\n   - Hardcoded secrets, API keys, or credentials\n   - Authentication and authorization flaws\n   - Insecure data handling or exposure\n   - Unsafe deserialization or type confusion\n4. For critical/high security findings, use `fix_code` to generate a secure fix\n\nReport findings sorted by severity. Explain the attack vector for each.',
            },
          },
        ],
      };
    }

    if (name === 'explain-and-fix') {
      const language = (args?.language as string) || 'the code';
      return {
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: `Review, explain, and fix issues in ${language}.\n\n1. Get the current diff with \`git diff\` (or \`git diff --cached\` for staged)\n2. Pass it to the \`review_code\` tool\n3. For each finding:\n   - Explain what the issue is and why it matters in plain language\n   - Describe the impact if left unfixed\n   - Use \`fix_code\` to generate a concrete fix\n   - Apply the fix to the code\n4. Summarize all changes made\n\nPrioritize critical and high-severity issues first.`,
            },
          },
        ],
      };
    }

    return {
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Unknown prompt: ${name}`,
          },
        },
      ],
      isError: true,
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    // Get token via OAuth or API token
    const token = await authManager.getToken();

    if (!token) {
      return {
        content: [{
          type: 'text' as const,
          text: '❌ **Not authenticated with CodePeel.**\n\nTo authenticate your MCP server with CodePeel:\n\n1. Go to **https://codepeel.com/app/settings?tab=api-tokens**\n2. Click **Create API Token** (starts with `cpk_`)\n3. Add `"CODEPEEL_TOKEN": "cpk_your_token"` to your MCP configuration file (`.mcp.json` or `claude_desktop_config.json` under `"env"`).\n\nOr set it in your shell environment:\n`export CODEPEEL_TOKEN=cpk_your_token`',
        }],
        isError: true,
      };
    }

    try {
      let validated: any;
      switch (name) {
        case 'review_code':
          validated = ReviewCodeArgsSchema.parse(args);
          return await reviewCode(REVIEW_BASE, API_BASE, token, validated);
        case 'fix_code':
          validated = FixCodeArgsSchema.parse(args);
          return await generateFix(API_BASE, token, validated);
        case 'ask_codepeel':
          validated = AskCodePeelArgsSchema.parse(args);
          return await askCodePeel(API_BASE, token, validated);
        case 'check_credits':
          validated = CheckCreditsArgsSchema.parse(args ?? {});
          return await checkCredits(API_BASE, token);
        case 'list_workspaces':
          return await callReviewData(API_BASE, token, name, ListWorkspacesArgsSchema.parse(args ?? {}));
        case 'list_team_members':
          return await callReviewData(API_BASE, token, name, ListTeamMembersArgsSchema.parse(args ?? {}));
        case 'search_reviews':
          return await callReviewData(API_BASE, token, name, SearchReviewsArgsSchema.parse(args ?? {}));
        case 'get_review':
          return await callReviewData(API_BASE, token, name, GetReviewArgsSchema.parse(args ?? {}));
        case 'search_findings':
          return await callReviewData(API_BASE, token, name, SearchFindingsArgsSchema.parse(args ?? {}));
        case 'get_review_analytics':
          return await callReviewData(API_BASE, token, name, GetReviewAnalyticsArgsSchema.parse(args ?? {}));
        default:
          return {
            content: [{ type: 'text' as const, text: `Unknown tool: ${name}` }],
            isError: true,
          };
      }
    } catch (error: any) {
      return {
        content: [{ type: 'text' as const, text: `Error: ${error.message}` }],
        isError: true,
      };
    }
  });

  async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error(`[CodePeel MCP] Server started v${version}`);
  }

  main().catch((error) => {
    console.error('[CodePeel MCP] Fatal error:', error);
    process.exit(1);
  });
}
