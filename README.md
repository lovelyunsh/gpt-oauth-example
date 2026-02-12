# oauth-llm

## Overview

oauth-llm은 OpenCode 스타일의 ChatGPT OAuth 인증 흐름과 Codex 모델 사용 방식을 실전 형태로 분리한 샘플 프로젝트입니다. JavaScript 웹 UI 버전과 Python CLI 버전을 각각 바로 실행할 수 있고, 저장소 내부 `.auth/`를 통해 토큰을 재사용하며 Docker로도 쉽게 배포할 수 있습니다.

- `js-version/`: JavaScript web UI + OAuth + Codex chat
- `python-version/`: Python OAuth + Codex chat demo

## JavaScript

```bash
cd js-version
node server.mjs
```

## Python

```bash
cd python-version
python3 oauth_codex.py
python3 chat_demo.py "안녕"
```

## Docker (JS server)

```bash
docker build -f Dockerfile.js -t oauth-llm-js .
docker run --rm -p 3000:3000 -v "$(pwd)/.auth:/app/.auth" oauth-llm-js
```

- container runs `node js-version/server.mjs`
- OAuth tokens are read/write in `.auth/auth-js.json`
