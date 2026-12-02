/**
 * MCP Social Media Post Generator Tool
 * 
 * Exposes MCP tool `generate_social_posts` allowing AI coding agents
 * (Antigravity, Claude Code, Cursor) to generate social post images
 * directly from project context.
 */

// @ts-ignore
import { renderSocialPostImages } from '../../../social/render-node.js';

export interface GenerateSocialPostArgs {
  headline?: string;
  accent?: string;
  description?: string;
  badge?: string;
  priceNew?: string;
  filename?: string;
  outputDir?: string;
  sizes?: Array<'square' | 'story' | 'twitter' | 'linkedin' | 'portrait'>;
}

export async function generateSocialPosts(args: GenerateSocialPostArgs) {
  try {
    const exportedFiles: string[] = await renderSocialPostImages({
      headline: args.headline || 'Finds the bugs.',
      accent: args.accent || 'Opens the fix.',
      description: args.description || "The first code reviewer that opens PRs with fixes applied.",
      badge: args.badge || 'AI Code Reviewer',
      priceNew: args.priceNew || '$9.99',
      filename: args.filename || 'codepeel-social',
      outputDir: args.outputDir,
      sizes: args.sizes
    });

    return {
      content: [
        {
          type: 'text' as const,
          text: `✅ Generated ${exportedFiles.length} social post images:\n` +
                exportedFiles.map((f: string) => `- ${f}`).join('\n') +
                `\n\n👉 Preview page with floating download button: file://${process.cwd()}/social/social-post.html`
        }
      ]
    };
  } catch (error: any) {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: `Failed to generate social post images: ${error.message || String(error)}`
        }
      ]
    };
  }
}
