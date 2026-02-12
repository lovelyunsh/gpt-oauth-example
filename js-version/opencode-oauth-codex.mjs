import http from "node:http";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import path from "node:path";
import { promises as fs } from "node:fs";
import { fileURLToPath } from "node:url";

export const OPENAI_OAUTH = {
  clientId: "app_EMoamEEZ73f0CkXaXp7hrann",
  issuer: "https://auth.openai.com",
  authorizeUrl: "https://auth.openai.com/oauth/authorize",
  tokenUrl: "https://auth.openai.com/oauth/token",
  redirectPath: "/auth/callback",
  port: 1455,
  scope: "openid profile email offline_access",
  originator: "opencode",
};

export const CODEX_API = {
  baseUrl: "https://chatgpt.com/backend-api",
  responsesPath: "/codex/responses",
};

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_AUTH_FILE = path.join(HERE, "..", ".auth", "auth-js.json");

export const ALLOWED_MODELS = new Set([
  "gpt-5.2",
  "gpt-5.2-codex",
  "gpt-5.3-codex",
  "gpt-5.1-codex",
  "gpt-5.1-codex-max",
  "gpt-5.1-codex-mini",
]);

export const MODEL_MAP = {
  "gpt-5.2": "gpt-5.2",
  "gpt-5.2-none": "gpt-5.2",
  "gpt-5.2-low": "gpt-5.2",
  "gpt-5.2-medium": "gpt-5.2",
  "gpt-5.2-high": "gpt-5.2",
  "gpt-5.2-xhigh": "gpt-5.2",
  "gpt-5.2-codex": "gpt-5.2-codex",
  "gpt-5.2-codex-low": "gpt-5.2-codex",
  "gpt-5.2-codex-medium": "gpt-5.2-codex",
  "gpt-5.2-codex-high": "gpt-5.2-codex",
  "gpt-5.2-codex-xhigh": "gpt-5.2-codex",
  "gpt-5.1-codex": "gpt-5.1-codex",
  "gpt-5.1-codex-low": "gpt-5.1-codex",
  "gpt-5.1-codex-medium": "gpt-5.1-codex",
  "gpt-5.1-codex-high": "gpt-5.1-codex",
  "gpt-5.1-codex-max": "gpt-5.1-codex-max",
  "gpt-5.1-codex-max-low": "gpt-5.1-codex-max",
  "gpt-5.1-codex-max-medium": "gpt-5.1-codex-max",
  "gpt-5.1-codex-max-high": "gpt-5.1-codex-max",
  "gpt-5.1-codex-max-xhigh": "gpt-5.1-codex-max",
  "gpt-5.3-codex": "gpt-5.3-codex",
};

export function normalizeModel(model) {
  const mapped = MODEL_MAP[model] ?? model;
  if (!ALLOWED_MODELS.has(mapped)) {
    throw new Error(`Unsupported OAuth Codex model: ${model}`);
  }
  return mapped;
}

function base64UrlEncode(buffer) {
  return Buffer.from(buffer)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function randomUrlSafeString(bytes) {
  return base64UrlEncode(crypto.randomBytes(bytes));
}

export function generatePkce() {
  const verifier = randomUrlSafeString(32);
  const challenge = base64UrlEncode(crypto.createHash("sha256").update(verifier).digest());
  return { verifier, challenge };
}

export function generateState() {
  return randomUrlSafeString(16);
}

export function buildAuthorizeUrl({ redirectUri, challenge, state }) {
  const url = new URL(OPENAI_OAUTH.authorizeUrl);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", OPENAI_OAUTH.clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", OPENAI_OAUTH.scope);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("id_token_add_organizations", "true");
  url.searchParams.set("state", state);
  url.searchParams.set("codex_cli_simplified_flow", "true");
  url.searchParams.set("originator", OPENAI_OAUTH.originator);
  return url.toString();
}

export async function exchangeAuthorizationCode({ code, codeVerifier, redirectUri }) {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    client_id: OPENAI_OAUTH.clientId,
    code_verifier: codeVerifier,
  });

  const response = await fetch(OPENAI_OAUTH.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  if (!response.ok) {
    throw new Error(`Token exchange failed: ${response.status}`);
  }

  const tokens = await response.json();
  return {
    access: tokens.access_token,
    refresh: tokens.refresh_token,
    expires: Date.now() + ((tokens.expires_in ?? 3600) * 1000),
    idToken: tokens.id_token,
  };
}

export async function refreshAccessToken(refreshToken) {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: OPENAI_OAUTH.clientId,
  });

  const response = await fetch(OPENAI_OAUTH.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  if (!response.ok) {
    throw new Error(`Token refresh failed: ${response.status}`);
  }

  const tokens = await response.json();
  return {
    access: tokens.access_token,
    refresh: tokens.refresh_token,
    expires: Date.now() + ((tokens.expires_in ?? 3600) * 1000),
    idToken: tokens.id_token,
  };
}

export async function loadSavedAuth(authFile = DEFAULT_AUTH_FILE) {
  try {
    const raw = await fs.readFile(authFile, "utf8");
    const parsed = JSON.parse(raw);

    const oauth = parsed?.openai?.type === "oauth" ? parsed.openai : parsed;
    if (!oauth || oauth.type !== "oauth") return null;
    if (!oauth.refresh) return null;

    return {
      type: "oauth",
      access: oauth.access ?? "",
      refresh: oauth.refresh,
      expires: Number(oauth.expires ?? 0),
      accountId: oauth.accountId,
      idToken: oauth.idToken,
    };
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export async function saveAuth(auth, authFile = DEFAULT_AUTH_FILE) {
  const dir = path.dirname(authFile);
  await fs.mkdir(dir, { recursive: true });

  const payload = {
    openai: {
      type: "oauth",
      access: auth.access,
      refresh: auth.refresh,
      expires: auth.expires,
      accountId: auth.accountId,
      idToken: auth.idToken,
    },
  };

  await fs.writeFile(authFile, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
  await fs.chmod(authFile, 0o600);
}

export async function getReusableAuth({ authFile = DEFAULT_AUTH_FILE, forceLogin = false, openBrowser = true } = {}) {
  if (!forceLogin) {
    const saved = await loadSavedAuth(authFile);
    if (saved) {
      if (saved.access && saved.expires > Date.now()) {
        return saved;
      }
      const refreshed = await refreshAccessToken(saved.refresh);
      const merged = {
        ...saved,
        ...refreshed,
        accountId: saved.accountId ?? extractAccountId(refreshed),
      };
      await saveAuth(merged, authFile);
      return merged;
    }
  }

  if (!openBrowser) {
    throw new Error("No saved OAuth session. Login is required.");
  }

  const loggedIn = await loginWithBrowserOAuth({ openBrowser });
  await saveAuth({ type: "oauth", ...loggedIn }, authFile);
  return { type: "oauth", ...loggedIn };
}

export function decodeJwtClaims(token) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

export function extractAccountId(tokens) {
  const idClaims = tokens.idToken ? decodeJwtClaims(tokens.idToken) : null;
  const accessClaims = tokens.access ? decodeJwtClaims(tokens.access) : null;

  const claimSources = [idClaims, accessClaims];
  for (const claims of claimSources) {
    if (!claims) continue;
    if (claims.chatgpt_account_id) return claims.chatgpt_account_id;
    if (claims["https://api.openai.com/auth"]?.chatgpt_account_id) {
      return claims["https://api.openai.com/auth"].chatgpt_account_id;
    }
    if (Array.isArray(claims.organizations) && claims.organizations[0]?.id) {
      return claims.organizations[0].id;
    }
  }

  return undefined;
}

export function openBrowserUrl(url) {
  const command =
    process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open";

  try {
    const child = spawn(command, [url], {
      stdio: "ignore",
      detached: true,
      shell: process.platform === "win32",
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

export function startLocalOAuthServer({ expectedState, port = OPENAI_OAUTH.port }) {
  const redirectUri = `http://localhost:${port}${OPENAI_OAUTH.redirectPath}`;
  let codeResolver;
  let codeRejecter;
  const codePromise = new Promise((resolve, reject) => {
    codeResolver = resolve;
    codeRejecter = reject;
  });

  const server = http.createServer((req, res) => {
    const requestUrl = new URL(req.url ?? "", `http://localhost:${port}`);
    if (requestUrl.pathname !== OPENAI_OAUTH.redirectPath) {
      res.statusCode = 404;
      res.end("Not found");
      return;
    }

    const state = requestUrl.searchParams.get("state");
    const code = requestUrl.searchParams.get("code");
    const error = requestUrl.searchParams.get("error");

    if (error) {
      res.statusCode = 400;
      res.end("Authorization failed");
      codeRejecter(new Error(`OAuth error: ${error}`));
      return;
    }

    if (!code) {
      res.statusCode = 400;
      res.end("Missing authorization code");
      codeRejecter(new Error("Missing authorization code"));
      return;
    }

    if (state !== expectedState) {
      res.statusCode = 400;
      res.end("State mismatch");
      codeRejecter(new Error("State mismatch"));
      return;
    }

    res.statusCode = 200;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end("<html><body><h1>Authorization successful</h1><p>You can close this window.</p></body></html>");
    codeResolver(code);
  });

  return {
    redirectUri,
    waitForCode: (timeoutMs = 5 * 60 * 1000) =>
      Promise.race([
        codePromise,
        new Promise((_, reject) => {
          setTimeout(() => reject(new Error("OAuth callback timeout")), timeoutMs);
        }),
      ]),
    listen: () =>
      new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, "localhost", () => resolve());
      }),
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      }),
  };
}

export async function loginWithBrowserOAuth({ openBrowser = true } = {}) {
  const pkce = generatePkce();
  const state = generateState();
  const server = startLocalOAuthServer({ expectedState: state });
  await server.listen();

  const authorizeUrl = buildAuthorizeUrl({
    redirectUri: server.redirectUri,
    challenge: pkce.challenge,
    state,
  });

  if (openBrowser) {
    openBrowserUrl(authorizeUrl);
  }

  try {
    const code = await server.waitForCode();
    const tokens = await exchangeAuthorizationCode({
      code,
      codeVerifier: pkce.verifier,
      redirectUri: server.redirectUri,
    });
    const accountId = extractAccountId(tokens);
    return {
      type: "oauth",
      ...tokens,
      accountId,
      authorizeUrl,
    };
  } finally {
    await server.close();
  }
}

export function rewriteUrlForCodex(urlLike) {
  const url = new URL(urlLike);
  if (url.pathname.includes("/v1/responses") || url.pathname.includes("/chat/completions")) {
    return `${CODEX_API.baseUrl}${CODEX_API.responsesPath}`;
  }
  return url.toString();
}

export function createCodexHeaders({ accessToken, accountId, promptCacheKey, initHeaders }) {
  const headers = new Headers(initHeaders ?? {});
  headers.delete("x-api-key");
  headers.delete("authorization");
  headers.delete("Authorization");
  headers.set("Authorization", `Bearer ${accessToken}`);
  headers.set("chatgpt-account-id", accountId);
  headers.set("OpenAI-Beta", "responses=experimental");
  headers.set("originator", "codex_cli_rs");
  headers.set("accept", "text/event-stream");

  if (promptCacheKey) {
    headers.set("conversation_id", promptCacheKey);
    headers.set("session_id", promptCacheKey);
  }

  return headers;
}

export async function callCodexResponses({
  auth,
  authFile = DEFAULT_AUTH_FILE,
  forceLogin = false,
  model,
  input,
  reasoningEffort = "medium",
  textVerbosity = "medium",
  promptCacheKey,
}) {
  const normalizedModel = normalizeModel(model);
  let currentAuth = auth;

  if (!currentAuth) {
    currentAuth = await getReusableAuth({ authFile, forceLogin });
  }

  if (!currentAuth.access || currentAuth.expires <= Date.now()) {
    const refreshed = await refreshAccessToken(currentAuth.refresh);
    currentAuth = {
      ...currentAuth,
      ...refreshed,
      accountId: currentAuth.accountId ?? extractAccountId(refreshed),
    };
    await saveAuth(currentAuth, authFile);
  }

  const accountId = currentAuth.accountId ?? extractAccountId(currentAuth);
  if (!accountId) {
    throw new Error("Failed to resolve chatgpt-account-id from OAuth tokens");
  }

  const requestBody = {
    model: normalizedModel,
    stream: true,
    store: false,
    reasoning: { effort: reasoningEffort, summary: "auto" },
    text: { verbosity: textVerbosity },
    include: ["reasoning.encrypted_content"],
    input,
  };

  const headers = createCodexHeaders({
    accessToken: currentAuth.access,
    accountId,
    promptCacheKey,
    initHeaders: { "Content-Type": "application/json" },
  });

  return fetch(`${CODEX_API.baseUrl}${CODEX_API.responsesPath}`, {
    method: "POST",
    headers,
    body: JSON.stringify(requestBody),
  });
}
