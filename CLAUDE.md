# TripDiary — Claude Code setup

## 웹·앱 동시 개발 (먼저 읽기)

웹(Vercel)과 네이티브 앱(Expo, `mobile/`)을 여러 세션이 함께 만들어요. 작업을 시작하기 전에 `docs/PLATFORMS.md`를 읽고 따라요.

- 최신 main에서 새 브랜치를 만들어요. 한 브랜치는 한 영역만 고쳐요.
- 공용 계약(`src/domain/types.ts`, `src/data/**`, `supabase/migrations/**`, 루트 `package.json` 등)을 고칠 때는 먼저 `docs/PLATFORMS.md` §5 "진행 중 작업"에 적어요.
- 서버와 데이터 모양은 옛 앱 버전이 깨지지 않게 추가만 해요. RPC는 모양을 바꾸지 않고 `_v2`를 새로 만들어요.
- 운영 배포와 스토어 빌드는 main의 커밋으로만 해요.
- 답변과 문서는 한국어 해요체로 써요.
- 화면은 갈아 끼우는 조각(파츠)으로 만들어요. 새 조각·기능 스위치는 `docs/design/parts.md`를 따라요.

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

Start with a single agent. Use a project agent only when one of the triggers in "담당 에이전트 자동 활용" below applies, and state that reason before starting.

Use multiple agents for:

- **Verification after implementation:** once a change is finished, run `code-reviewer` as a separate pass. Add `security-reviewer` when the change touches auth, user input, or secrets. Run `e2e-runner` for changes that affect user flows.
- **Parallel research across context boundaries:** for example, surveying the web app (`src/`) and the native app (Expo, `mobile/`) separately, or exploring a large part of the codebase with `Explore` (use `model: haiku` for pure search). Each agent returns a summary, not full file contents.
- **Cross-platform changes with a clear interface:** split the work along a shared API contract. Keep the contract definition in one place.

Do not use multiple agents for:

- Sequential steps of one task (implement → test → review inside one feature). Handoffs lose context.
- Small, routine, or tightly coupled changes, such as single-file fixes.

Cost: a multi-agent run uses several times more tokens than a single agent on the same task.

Guidelines:

- Give verification agents concrete criteria: run the full test suite, include negative cases, and do not accept a quick partial pass.
- Keep parallel agents to a small number (2–3) unless the task clearly needs more.
- For many tools, use deferred tool search (ToolSearch) rather than adding agents just to hold tools. The Vercel MCP server is an example.

## 담당 에이전트 자동 활용 (TripDiary 세션 기본 규칙)

이 저장소의 세션은 아래 조건에 해당하면 소유자가 따로 말하지 않아도 담당 에이전트를 씁니다. 역할과 모델은 `docs/PROCESS.md` §8을 따르고, 호출 한도(§3)와 중복 금지 규칙은 그대로 지켜요.

| 상황 | 자동으로 쓰는 담당 |
| --- | --- |
| 새 기능 요청 | `planner`로 범위와 AC를 먼저 정함 → AC마다 `developer` |
| 버그 수정, 도메인 규칙 변경 | `tdd-guide` (실패 테스트 먼저) |
| typecheck, lint, build 실패 | `build-error-resolver` |
| 사용자 흐름(화면 동선) 변경 | `e2e-runner`로 스펙 작성·3회 검증 |
| 회차 끝 또는 AC 검수 요청 | `qa-tester` (회차당 1회) |
| 5개 이상 파일 또는 공용 계약 변경 | 커밋 전 `code-reviewer` |
| 인증, RLS, 키, 사진 권한, 서버 함수 변경 | `security-reviewer` |
| 새 화면이나 레이아웃 구조 변경 | `designer` |
| 출시 문안, 공지 | `marketer` (출시·큰 기능 공개 때만) |
| 출시 전 FAQ, 문의 정리 | `cs-manager` |
| PR 리뷰 | 공식 `code-review` 플러그인 |
| 넓은 코드 탐색 | 내장 `Explore` (단순 검색은 `model: haiku`) |
| 실기기·Xcode·서명 문제가 두 번 시도 뒤에도 불명확 | `ios-debugger` |

**회차 중에는 미루는 것**: E2E와 리뷰(`e2e-runner`·`code-reviewer`·`security-reviewer`·`qa-tester`)는 큰 회차 끝 정규 검증에서 한 번에 해요. 회차 중간에는 `npm run verify`만 돌려요(소유자 지시 2026-11-28, `docs/PROCESS.md` §2).

**쓰지 않는 경우**: 오타, 한 줄 문구, 설정 값처럼 작은 수정은 담당 없이 직접 처리합니다. 같은 일을 두 담당이 동시에 하지 않습니다.

**보고**: 담당을 부르면 결과의 핵심(파일, 확인 명령, 미실행 항목)을 소유자에게 짧게 알립니다. 담당의 요약을 그대로 믿지 않고, 구현에 쓸 사실은 원본에서 한 번 확인합니다.
