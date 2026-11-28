# TripDiary — Claude Code setup

## 웹·앱 동시 개발 (먼저 읽기)

웹(Vercel)과 네이티브 앱(Capacitor)을 여러 세션이 함께 만들어요. 작업을 시작하기 전에 `docs/PLATFORMS.md`를 읽고 따라요.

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
| [WorldFlowAI/everything-claude-code](https://github.com/WorldFlowAI/everything-claude-code) | Skills: `coding-standards`, `frontend-patterns`, `backend-patterns`, `tdd-workflow`, `verification-loop`, `web-security-checklist` (renamed from `security-review`). Agents: project-tailored copies in `.claude/agents/` (see the roster in `docs/PROCESS.md` §8). Commands: `/plan`, `/tdd`, `/e2e`, `/verify`, `/build-fix` |

docx/pdf/pptx/xlsx/skill-creator/claude-api from anthropics/skills are not copied because they are already built in.

## Plugins and MCP servers

| Tool | How it is installed | Notes |
| --- | --- | --- |
| [obra/superpowers](https://github.com/obra/superpowers) | `claude plugin install superpowers@superpowers-marketplace` | Planning, TDD, debugging, code review workflow skills |
| [jarrodwatts/claude-hud](https://github.com/jarrodwatts/claude-hud) | `claude plugin install claude-hud`, then `hud install` for the status line | Status line; first render appears after the next message |
| [upstash/context7](https://github.com/upstash/context7) | `claude plugin install context7@anthropic-plugin-directory` | Up-to-date library docs. Requires OAuth sign-in: run `/mcp`, select `plugin:context7:context7`, Authenticate |
| [Graphify-Labs/graphify](https://github.com/Graphify-Labs/graphify) | `uv tool install graphifyy`, then `graphify install` | Codebase knowledge graph, `/graphify` skill |
| [microsoft/playwright-mcp](https://github.com/microsoft/playwright-mcp) | `claude mcp add --scope user playwright -- npx -y @playwright/mcp@latest --headless --no-sandbox --executable-path /opt/pw-browsers/chromium-1243/chrome-linux64/chrome` | Adopted browser automation tool. Uses the Chromium pre-installed in cloud containers |

The environment setup script installs all of the above on a fresh container, so new sessions get them without manual steps.

## Browser automation

`playwright` MCP is the browser tool for this project. Use it for UI verification, E2E checks and screenshots.

`agent-browser` (installed by `scripts/setup-claude-tools.sh`) is kept for existing skill workflows. Prefer playwright MCP for new work.

If you need agent-browser in a cloud container, set:

```bash
export AGENT_BROWSER_ARGS=--no-sandbox
export AGENT_BROWSER_CA_CERT=/root/.ccr/ca-bundle.crt
```

## Multi-agent usage

Start with a single agent. Use multiple agents only when a concrete reason applies, and state that reason before starting.

Use multiple agents for:

- **Verification after implementation:** once a change is finished, run `code-reviewer` as a separate pass. Add `security-reviewer` when the change touches auth, user input, or secrets. Run `e2e-runner` for changes that affect user flows.
- **Parallel research across context boundaries:** for example, surveying the web app and the native app (Capacitor) separately, or exploring a large part of the codebase with `Explore` (use `model: haiku` for pure search). Each agent returns a summary, not full file contents.
- **Cross-platform changes with a clear interface:** split the work along a shared API contract. Keep the contract definition in one place.

Do not use multiple agents for:

- Sequential steps of one task (implement → test → review inside one feature). Handoffs lose context.
- Small, routine, or tightly coupled changes, such as single-file fixes.

Cost: a multi-agent run uses several times more tokens than a single agent on the same task.

Guidelines:

- Give verification agents concrete criteria: run the full test suite, include negative cases, and do not accept a quick partial pass.
- Keep parallel agents to a small number (2–3) unless the task clearly needs more.
- For many tools, use deferred tool search (ToolSearch) rather than adding agents just to hold tools. The Vercel MCP server is an example.
