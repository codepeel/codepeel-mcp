/**
 * CLI: codepeel-mcp credits
 * Check your CodePeel account balance and usage.
 *
 * Usage:
 *   npx -y @codepeelai/codepeel credits
 */

import { OAuthManager } from '../auth.js';
import { checkCredits } from '../tools/credits.js';

const BASE_URL = process.env.CODEPEEL_URL || 'https://www.codepeel.com';
const API_BASE = process.env.CODEPEEL_API_URL || `${BASE_URL}/api`;

export async function creditsCommand() {
  const authManager = new OAuthManager(BASE_URL);
  const token = await authManager.getToken();

  if (!token) {
    console.error('❌ Not authenticated with CodePeel.');
    console.error('   Please complete OAuth sign-in to authorize.\n');
    process.exit(1);
  }

  const result = await checkCredits(API_BASE, token);
  const text = result.content[0]?.text || '';

  if (result.isError) {
    console.error(text);
    process.exit(1);
  }

  console.log(text);
}
