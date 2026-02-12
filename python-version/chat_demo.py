# pyright: reportImplicitRelativeImport=false
from __future__ import annotations

import argparse
import json
from urllib.request import Request, urlopen

from oauth_codex import get_reusable_auth, normalize_model


def parse_sse_text(raw: str) -> str:
    reply = ""
    for line in raw.split("\n"):
        if not line.startswith("data:"):
            continue
        payload = line[5:].strip()
        if not payload or payload == "[DONE]":
            continue
        try:
            data = json.loads(payload)
        except json.JSONDecodeError:
            continue

        if data.get("type") == "response.output_text.delta" and isinstance(data.get("delta"), str):
            reply += data["delta"]

        output = data.get("output")
        if isinstance(output, list):
            for out in output:
                content = out.get("content") if isinstance(out, dict) else None
                if not isinstance(content, list):
                    continue
                for item in content:
                    if isinstance(item, dict) and item.get("type") == "output_text" and isinstance(item.get("text"), str):
                        reply += item["text"]
    return reply.strip()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("message", help="message to send")
    parser.add_argument("--model", default="gpt-5.2-codex", help="model id")
    args = parser.parse_args()

    auth = get_reusable_auth(force_login=False, open_browser=True)
    model = normalize_model(args.model)

    account_id = auth.accountId
    if not account_id:
        raise RuntimeError("Missing chatgpt-account-id. Re-login required.")

    body = {
        "model": model,
        "stream": True,
        "store": False,
        "instructions": "You are OpenCode, a coding assistant. Be concise and practical.",
        "reasoning": {"effort": "medium", "summary": "auto"},
        "text": {"verbosity": "medium"},
        "include": ["reasoning.encrypted_content"],
        "input": [{"role": "user", "content": [{"type": "input_text", "text": args.message}]}],
    }

    req = Request(
        "https://chatgpt.com/backend-api/codex/responses",
        data=json.dumps(body).encode("utf-8"),
        method="POST",
    )
    req.add_header("Content-Type", "application/json")
    req.add_header("Authorization", f"Bearer {auth.access}")
    req.add_header("chatgpt-account-id", account_id)
    req.add_header("OpenAI-Beta", "responses=experimental")
    req.add_header("originator", "opencode")
    req.add_header("accept", "text/event-stream")

    with urlopen(req, timeout=60) as resp:
        raw = resp.read().decode("utf-8", errors="replace")
        print(parse_sse_text(raw) or "(empty)")


if __name__ == "__main__":
    main()
