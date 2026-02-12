import http from "node:http";
import path from "node:path";
import { promises as fs } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_AUTH_FILE,
  buildAuthorizeUrl,
  exchangeAuthorizationCode,
  extractAccountId,
  generatePkce,
  generateState,
  getReusableAuth,
  normalizeModel,
  saveAuth,
  startLocalOAuthServer,
} from "./opencode-oauth-codex.mjs";

const PORT = Number(process.env.PORT ?? 3000);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(HERE, "public");

const state = {
  authStatus: "disconnected",
  authError: "",
  authUrl: "",
};

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function parseSseText(raw) {
  const lines = raw.split("\n");
  let reply = "";

  for (const line of lines) {
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (!payload || payload === "[DONE]") continue;

    let parsed;
    try {
      parsed = JSON.parse(payload);
    } catch {
      continue;
    }

    if (parsed.type === "response.output_text.delta" && typeof parsed.delta === "string") {
      reply += parsed.delta;
      continue;
    }

    if (Array.isArray(parsed.output)) {
      for (const out of parsed.output) {
        if (!Array.isArray(out.content)) continue;
        for (const content of out.content) {
          if (content.type === "output_text" && typeof content.text === "string") {
            reply += content.text;
          }
        }
      }
    }
  }

  return reply.trim();
}

async function ensureConnected() {
  try {
    await getReusableAuth({ authFile: DEFAULT_AUTH_FILE, openBrowser: false });
    state.authStatus = "connected";
    state.authError = "";
  } catch {
    state.authStatus = "disconnected";
  }
}

async function startOauthFlow() {
  if (state.authStatus === "pending" && state.authUrl) {
    return state.authUrl;
  }

  const pkce = generatePkce();
  const oauthState = generateState();
  const callbackServer = startLocalOAuthServer({ expectedState: oauthState });
  await callbackServer.listen();

  const authorizeUrl = buildAuthorizeUrl({
    redirectUri: callbackServer.redirectUri,
    challenge: pkce.challenge,
    state: oauthState,
  });

  state.authStatus = "pending";
  state.authError = "";
  state.authUrl = authorizeUrl;

  (async () => {
    try {
      const code = await callbackServer.waitForCode();
      const tokens = await exchangeAuthorizationCode({
        code,
        codeVerifier: pkce.verifier,
        redirectUri: callbackServer.redirectUri,
      });

      const auth = {
        type: "oauth",
        ...tokens,
        accountId: extractAccountId(tokens),
      };
      await saveAuth(auth, DEFAULT_AUTH_FILE);
      state.authStatus = "connected";
      state.authError = "";
      state.authUrl = "";
    } catch (error) {
      state.authStatus = "error";
      state.authError = error instanceof Error ? error.message : "OAuth failed";
      state.authUrl = "";
    } finally {
      await callbackServer.close();
    }
  })();

  return authorizeUrl;
}

async function callChat({ model, message }) {
  const selectedModel = normalizeModel(model);
  const auth = await getReusableAuth({ authFile: DEFAULT_AUTH_FILE, openBrowser: false });
  const accountId = auth.accountId ?? extractAccountId(auth);

  if (!accountId) {
    throw new Error("Missing chatgpt-account-id. Please reconnect OAuth.");
  }

  const body = {
    model: selectedModel,
    stream: true,
    store: false,
    instructions:
      "You are OpenCode, a coding assistant. Be concise, accurate, and prioritize actionable engineering help.",
    reasoning: { effort: "medium", summary: "auto" },
    text: { verbosity: "medium" },
    include: ["reasoning.encrypted_content"],
    input: [{ role: "user", content: [{ type: "input_text", text: message }] }],
  };

  const headers = new Headers({ "Content-Type": "application/json" });
  headers.set("Authorization", `Bearer ${auth.access}`);
  headers.set("chatgpt-account-id", accountId);
  headers.set("OpenAI-Beta", "responses=experimental");
  headers.set("originator", "opencode");
  headers.set("accept", "text/event-stream");

  const response = await fetch("https://chatgpt.com/backend-api/codex/responses", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Chat request failed (${response.status}): ${text.slice(0, 400)}`);
  }

  const raw = await response.text();
  const reply = parseSseText(raw);
  return reply || "(빈 응답)";
}

async function serveStatic(req, res) {
  const reqUrl = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const filePath = reqUrl.pathname === "/" ? path.join(PUBLIC_DIR, "index.html") : path.join(PUBLIC_DIR, reqUrl.pathname);

  try {
    const content = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const type =
      ext === ".html"
        ? "text/html; charset=utf-8"
        : ext === ".js"
          ? "text/javascript; charset=utf-8"
          : ext === ".css"
            ? "text/css; charset=utf-8"
            : "application/octet-stream";
    res.writeHead(200, { "Content-Type": type });
    res.end(content);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url ?? "/", `http://localhost:${PORT}`);

    if (req.method === "GET" && reqUrl.pathname === "/api/auth/status") {
      await ensureConnected();
      sendJson(res, 200, {
        status: state.authStatus,
        error: state.authError,
      });
      return;
    }

    if (req.method === "POST" && reqUrl.pathname === "/api/auth/start") {
      const authorizeUrl = await startOauthFlow();
      sendJson(res, 200, { authorizeUrl, status: state.authStatus });
      return;
    }

    if (req.method === "POST" && reqUrl.pathname === "/api/chat") {
      if (state.authStatus !== "connected") {
        sendJson(res, 401, { error: "OAuth 연결이 필요합니다." });
        return;
      }

      const body = await readJsonBody(req);
      if (!body.message || typeof body.message !== "string") {
        sendJson(res, 400, { error: "message is required" });
        return;
      }

      const reply = await callChat({ model: body.model ?? "gpt-5.2-codex", message: body.message });
      sendJson(res, 200, { reply });
      return;
    }

    await serveStatic(req, res);
  } catch (error) {
    sendJson(res, 500, { error: error instanceof Error ? error.message : "internal error" });
  }
});

await ensureConnected();

server.listen(PORT, () => {
  console.log(`Web UI running at http://localhost:${PORT}`);
});
