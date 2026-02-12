import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { promises as fs } from "node:fs";
import {
  buildAuthorizeUrl,
  decodeJwtClaims,
  generatePkce,
  getReusableAuth,
  loadSavedAuth,
  normalizeModel,
  saveAuth,
  rewriteUrlForCodex,
} from "./opencode-oauth-codex.mjs";

test("PKCE verifier/challenge are generated", () => {
  const pkce = generatePkce();
  assert.ok(pkce.verifier.length > 20);
  assert.ok(pkce.challenge.length > 20);
});

test("authorize URL contains required OAuth params", () => {
  const url = new URL(
    buildAuthorizeUrl({
      redirectUri: "http://localhost:1455/auth/callback",
      challenge: "abc123",
      state: "state-1",
    }),
  );

  assert.equal(url.origin, "https://auth.openai.com");
  assert.equal(url.pathname, "/oauth/authorize");
  assert.equal(url.searchParams.get("code_challenge"), "abc123");
  assert.equal(url.searchParams.get("state"), "state-1");
  assert.equal(url.searchParams.get("codex_cli_simplified_flow"), "true");
  assert.equal(url.searchParams.get("id_token_add_organizations"), "true");
  assert.equal(url.searchParams.get("originator"), "opencode");
});

test("model normalization maps GPT-5.2 variants", () => {
  assert.equal(normalizeModel("gpt-5.2-medium"), "gpt-5.2");
  assert.equal(normalizeModel("gpt-5.2-codex-xhigh"), "gpt-5.2-codex");
});

test("model normalization rejects unsupported models", () => {
  assert.throws(() => normalizeModel("gpt-4o"), /Unsupported OAuth Codex model/);
});

test("URL rewrite maps OpenAI responses endpoints to codex endpoint", () => {
  const rewritten = rewriteUrlForCodex("https://api.openai.com/v1/responses");
  assert.equal(rewritten, "https://chatgpt.com/backend-api/codex/responses");
});

test("JWT decoder returns payload claims", () => {
  const payload = Buffer.from(JSON.stringify({ chatgpt_account_id: "org_123" }), "utf8").toString("base64url");
  const token = `header.${payload}.sig`;
  const claims = decodeJwtClaims(token);
  assert.equal(claims.chatgpt_account_id, "org_123");
});

test("saved auth can be loaded and reused without login", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "oauth-codex-test-"));
  const authFile = path.join(tempDir, "auth.json");

  const auth = {
    type: "oauth",
    access: "access-token",
    refresh: "refresh-token",
    expires: Date.now() + 60_000,
    accountId: "org_123",
  };

  await saveAuth(auth, authFile);
  const loaded = await loadSavedAuth(authFile);
  assert.equal(loaded.refresh, "refresh-token");
  assert.equal(loaded.accountId, "org_123");

  const reused = await getReusableAuth({ authFile, forceLogin: false });
  assert.equal(reused.access, "access-token");
  assert.equal(reused.refresh, "refresh-token");

  await fs.rm(tempDir, { recursive: true, force: true });
});
