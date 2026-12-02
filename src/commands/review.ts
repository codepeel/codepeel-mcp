/**
 * CLI: codepeel-mcp review
 * Reads a diff from stdin and runs a code review.
 *
 * Usage:
 *   git diff | npx -y @codepeelai/codepeel review
 *   git diff --cached | npx -y @codepeelai/codepeel review
 *   cat changes.patch | npx -y @codepeelai/codepeel review
 */

import { OAuthManager } from '../auth.js';
import { reviewCode } from '../tools/review.js';

const BASE_URL = process.env.CODEPEEL_URL || 'https://www.codepeel.com';
const API_BASE = process.env.CODEPEEL_API_URL || `${BASE_URL}/api`;
const REVIEW_BASE = process.env.CODEPEEL_REVIEW_URL || `${API_BASE}/ide/review`;

export async function reviewCommand() {
  const authManager = new OAuthManager(BASE_URL);
  const token = await authManager.getToken();

  if (!token) {
    console.error('❌ Not authenticated with CodePeel.');
    console.error('   Please complete OAuth sign-in to authorize.\n');
    process.exit(1);
  }

  // Read diff from stdin
  const chunks: Buffer[] = [];
  const stdin = process.stdin;

  if (stdin.isTTY) {
    console.error('❌ No input. Pipe a diff into this command:');
    console.error('   git diff | npx -y @codepeelai/codepeel review');
    console.error('   git diff --cached | npx -y @codepeelai/codepeel review\n');
    process.exit(1);
  }

  for await (const chunk of stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  const diff = Buffer.concat(chunks).toString('utf-8');

  if (!diff.trim()) {
    console.log('✅ No changes to review (empty diff).');
    process.exit(0);
  }

  console.error('🔍 Reviewing...\n');

  const result = await reviewCode(REVIEW_BASE, API_BASE, token, { diff, repo: 'local' });
  const text = result.content[0]?.text || '';

  if (result.isError) {
    console.error(text);
    process.exit(1);
  }

  console.log(text);
}
