# OpenCode OAuth + GPT-5.2/Codex Extract

OpenCode source flow only for:

- ChatGPT OAuth login (PKCE + localhost callback)
- GPT-5.2 / Codex model normalization
- Codex backend request (`https://chatgpt.com/backend-api/codex/responses`)

## Files

- `opencode-oauth-codex.mjs`: extracted implementation
- `opencode-oauth-codex.test.mjs`: small verification tests
- `server.mjs`: local web server (OAuth + chat API)
- `public/index.html`: web UI (connect button + model select + chat)

## Web UI run

```bash
node server.mjs
```

Or from repository root:

```bash
node js-version/server.mjs
```

Open `http://localhost:3000`

1. Click `GPT 연결`
2. Complete OAuth in popup
3. Status becomes `연결완료`
4. Choose model and chat

## Quick use

```js
import { getReusableAuth, callCodexResponses } from "./opencode-oauth-codex.mjs";

// First run: browser login
// Next runs: reuse saved token, no login prompt
const auth = await getReusableAuth();

const response = await callCodexResponses({
  auth,
  model: "gpt-5.2-codex-medium",
  input: [{ role: "user", content: [{ type: "input_text", text: "hello" }] }],
});

console.log(response.status);
```

Auth is saved to `../.auth/auth-js.json` (repository-local) by default.

- force re-login: `await getReusableAuth({ forceLogin: true })`
- custom auth file: `await getReusableAuth({ authFile: "/path/to/auth.json" })`

## Test

```bash
node --test opencode-oauth-codex.test.mjs
```
