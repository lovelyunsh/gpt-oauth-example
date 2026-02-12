# Python Version

OpenCode OAuth flow (PKCE + localhost callback) reimplemented in Python.

## Files

- `oauth_codex.py`: OAuth login, token save/load/refresh, model normalization
- `chat_demo.py`: send one message to Codex responses endpoint

## Run

```bash
python3 oauth_codex.py
```

First run opens browser for OAuth; then tokens are reused.

Default auth file:

- `../.auth/auth-python.json` (repository-local)

Chat test:

```bash
python3 chat_demo.py "hello"
python3 chat_demo.py "코드 리뷰 체크리스트 알려줘" --model gpt-5.2-codex
```
