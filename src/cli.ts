#!/usr/bin/env node

/**
 * CodePeel MCP Server
 *
 * Commands:
 *   (no args)      Start the MCP server (used by AI editors)
 *   review         Review a diff from stdin or file
 *   credits        Check your account balance
 *   help           Show this help message
 */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

function getVersion(): string {
  try {
    const __filename = fileURLToPath(import.meta.url);
    const pkg = JSON.parse(readFileSync(join(dirname(__filename), '..', 'package.json'), 'utf-8'));
    return pkg.version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

const command = process.argv[2];

switch (command) {
  case 'review':
    import('./commands/review.js').then(m => m.reviewCommand());
    break;

  case 'credits':
    import('./commands/credits.js').then(m => m.creditsCommand());
    break;

  case 'help':
  case '--help':
  case '-h':
    printHelp();
    break;

  case 'version':
  case '--version':
  case '-v':
    console.log(`codepeel v${getVersion()}`);
    break;

  default:
    // No command = start MCP server (this is what editors call)
    if (command && !command.startsWith('-')) {
      console.error(`Unknown command: ${command}\n`);
      printHelp();
      process.exit(1);
    }
    import('./server.js').then(m => m.startServer());
    break;
}

function printHelp() {
  console.log(`
  CodePeel MCP Server

  Usage: npx -y @codepeelai/codepeel [command]

  Commands:
    (none)         Start MCP server (used by AI editors)
    review         Review code from stdin (pipe git diff)
    credits        Check your review balance
    help           Show this help

  Setup:
    npx add-mcp @codepeelai/codepeel -g

  Docs: https://codepeel.com/docs/mcp
`);
}
