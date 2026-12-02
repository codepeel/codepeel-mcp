import { randomBytes, createHash } from 'crypto';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';

const TOKEN_FILE = join(homedir(), '.codepeel', 'auth.json');
const CLIENT_NAME = 'CodePeel MCP Server';

interface StoredAuth {
  access_token: string;
  expires_at: number;
}

interface OAuthMetadata {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  registration_endpoint: string;
}

interface ClientRegistration {
  client_id: string;
  client_secret?: string;
}

/**
 * OAuth 2.0 + PKCE authentication for MCP server.
 * Falls back to API token if OAuth is not available.
 */
export class OAuthManager {
  private baseUrl: string;
  private token: string | null = null;
  private metadata: OAuthMetadata | null = null;
  private clientRegistration: ClientRegistration | null = null;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
    this.loadStoredAuth();
  }

  private loadStoredAuth() {
    try {
      if (existsSync(TOKEN_FILE)) {
        const data = JSON.parse(readFileSync(TOKEN_FILE, 'utf-8'));
        if (data.access_token && data.expires_at > Date.now()) {
          this.token = data.access_token;
        }
      }
    } catch {}
  }

  private saveAuth(data: StoredAuth) {
    try {
      const dir = join(homedir(), '.codepeel');
      if (!existsSync(dir)) {
        const fs = require('fs');
        fs.mkdirSync(dir, { recursive: true });
      }
      writeFileSync(TOKEN_FILE, JSON.stringify(data, null, 2));
    } catch {}
  }

  /**
   * Get access token via CODEPEEL_TOKEN environment variable or stored auth file.
   */
  async getToken(): Promise<string | null> {
    // 1. Check CODEPEEL_TOKEN environment variable (highest priority)
    if (process.env.CODEPEEL_TOKEN) {
      return process.env.CODEPEEL_TOKEN;
    }

    // 2. Check stored token (~/.codepeel/auth.json)
    if (this.token) return this.token;

    // Reload stored auth file in case it was created/updated recently
    this.loadStoredAuth();
    if (this.token) return this.token;

    return null;
  }

  private async startOAuthFlow(): Promise<string> {
    // Discover OAuth metadata
    this.metadata = await this.discoverMetadata();

    // Register client if needed
    if (!this.clientRegistration) {
      this.clientRegistration = await this.registerClient();
    }

    // Generate PKCE parameters
    const codeVerifier = randomBytes(32).toString('base64url');
    const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
    const state = randomBytes(16).toString('hex');

    // Start local server to receive callback
    const { createServer } = await import('http');
    const { URL } = await import('url');

    return new Promise((resolve, reject) => {
      const server = createServer(async (req, res) => {
        const url = new URL(req.url!, `http://localhost`);

        if (url.pathname === '/callback') {
          const code = url.searchParams.get('code');
          const returnedState = url.searchParams.get('state');

          if (!code || returnedState !== state) {
            res.writeHead(400);
            res.end('Invalid callback');
            reject(new Error('Invalid callback'));
            return;
          }

          // Exchange code for token
          try {
            const tokenData = await this.exchangeCode(code, codeVerifier);
            this.token = tokenData.access_token;
            this.saveAuth({
              access_token: tokenData.access_token,
              expires_at: Date.now() + (tokenData.expires_in || 3600) * 1000,
            });

            res.writeHead(200, { 'Content-Type': 'text/html' });
            res.end(`
              <!DOCTYPE html>
              <html>
              <head><meta charset="utf-8"><title>CodePeel</title></head>
              <body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#090909;font-family:system-ui,sans-serif;">
                <div style="text-align:center;color:white;">
                  <h2 style="color:#10B981;">✓ Authenticated</h2>
                  <p style="color:rgba(255,255,255,0.5);">You can close this window and return to your editor.</p>
                </div>
                <script>setTimeout(()=>window.close(),2000)</script>
              </body>
              </html>
            `);

            server.close();
            resolve(tokenData.access_token);
          } catch (err) {
            res.writeHead(500);
            res.end('Token exchange failed');
            reject(err);
          }
        }
      });

      server.listen(0, '127.0.0.1', () => {
        const port = (server.address() as any).port;
        const redirectUri = `http://127.0.0.1:${port}/callback`;

        // Open browser
        const authUrl = new URL(this.metadata!.authorization_endpoint);
        authUrl.searchParams.set('client_id', this.clientRegistration!.client_id);
        authUrl.searchParams.set('redirect_uri', redirectUri);
        authUrl.searchParams.set('code_challenge', codeChallenge);
        authUrl.searchParams.set('code_challenge_method', 'S256');
        authUrl.searchParams.set('state', state);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('scope', 'mcp:read mcp:write');

        console.log(`\n[CodePeel] Opening browser for authentication...`);
        console.log(`[CodePeel] If the browser doesn't open, visit:\n${authUrl.toString()}\n`);

        // Open browser
        const { exec } = require('child_process');
        const platform = process.platform;
        if (platform === 'win32') {
          exec(`start "${authUrl.toString()}"`);
        } else if (platform === 'darwin') {
          exec(`open "${authUrl.toString()}"`);
        } else {
          exec(`xdg-open "${authUrl.toString()}"`);
        }
      });

      server.on('error', reject);

      // Timeout after 5 minutes
      setTimeout(() => {
        server.close();
        reject(new Error('Authentication timed out'));
      }, 5 * 60 * 1000);
    });
  }

  private async discoverMetadata(): Promise<OAuthMetadata> {
    const metadataUrl = `${this.baseUrl}/.well-known/oauth-authorization-server`;
    const response = await fetch(metadataUrl);

    if (!response.ok) {
      // Fall back to default endpoints
      return {
        issuer: this.baseUrl,
        authorization_endpoint: `${this.baseUrl}/authorize`,
        token_endpoint: `${this.baseUrl}/token`,
        registration_endpoint: `${this.baseUrl}/register`,
      };
    }

    return response.json();
  }

  private async registerClient(): Promise<ClientRegistration> {
    const response = await fetch(this.metadata!.registration_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: CLIENT_NAME,
        redirect_uris: ['http://127.0.0.1:*/callback'],
        grant_types: ['authorization_code'],
        response_types: ['code'],
      }),
    });

    if (!response.ok) {
      throw new Error('Client registration failed');
    }

    return response.json();
  }

  private async exchangeCode(code: string, codeVerifier: string): Promise<{ access_token: string; expires_in: number }> {
    const response = await fetch(this.metadata!.token_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        code,
        redirect_uri: 'http://127.0.0.1:*/callback',
        client_id: this.clientRegistration!.client_id,
        code_verifier: codeVerifier,
      }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error_description || 'Token exchange failed');
    }

    return response.json();
  }
}
