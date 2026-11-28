# TripDiary — Claude Code setup

## 웹·앱 동시 개발 (먼저 읽기)

웹(Vercel)과 네이티브 앱(Expo, `mobile/`)을 여러 세션이 함께 만들어요. 작업을 시작하기 전에 `docs/PLATFORMS.md`를 읽고 따라요.

- 최신 main에서 새 브랜치를 만들어요. 한 브랜치는 한 영역만 고쳐요.
- 공용 계약(`src/domain/types.ts`, `src/data/**`, `supabase/migrations/**`, `package.json` 등)을 고칠 때는 먼저 `docs/PLATFORMS.md` §5 "진행 중 작업"에 적어요.
- 서버와 데이터 모양은 옛 앱 버전이 깨지지 않게 추가만 해요. RPC는 모양을 바꾸지 않고 `_v2`를 새로 만들어요.
- 운영 배포와 스토어 빌드는 main의 커밋으로만 해요.
- 답변과 문서는 한국어 해요체로 써요.

## Installed skills (`.claude/skills`)

| Source | Skills |
| --- | --- |
| [vercel-labs/agent-browser](https://github.com/vercel-labs/agent-browser) | `agent-browser` — browser automation / QA. Load the real guide with `agent-browser skills get core`. |
| [anthropics/skills](https://github.com/anthropics/skills) | `frontend-design`, `webapp-testing`, `web-artifacts-builder`, `mcp-builder`, `theme-factory`, `canvas-design`, `algorithmic-art`, `doc-coauthoring` |
| [meta/astryx](https://github.com/meta/astryx) | `astryx` — design system / UI library via the `astryx` CLI |
| [WorldFlowAI/everything-claude-code](https://github.com/WorldFlowAI/everything-claude-code) | Skills: `coding-standards`, `frontend-patterns`, `backend-patterns`, `tdd-workflow`, `verification-loop`, `web-security-checklist` (renamed from `security-review`). Agents: `architect`, `planner`, `code-reviewer`, `security-reviewer`, `e2e-runner`, `tdd-guide`, `build-error-resolver`. Commands: `/plan`, `/tdd`, `/e2e`, `/verify`, `/build-fix` |

docx/pdf/pptx/xlsx/skill-creator/claude-api from anthropics/skills are not copied because they are already built in.

## Tool setup

Run `scripts/setup-claude-tools.sh` once per machine (installs `agent-browser` and `astryx` CLIs).

The script also runs `agent-browser install`, which downloads the current Chrome for Testing; agent-browser finds it automatically, so do not set `AGENT_BROWSER_EXECUTABLE_PATH` (the Chromium pre-installed at `/opt/pw-browsers/chromium` in cloud containers is outdated).

In Claude Code cloud containers, also set:

```bash
export AGENT_BROWSER_ARGS=--no-sandbox
export AGENT_BROWSER_CA_CERT=/root/.ccr/ca-bundle.crt
```
