# TripDiary — Claude Code setup

## Installed skills (`.claude/skills`)

| Source | Skills |
| --- | --- |
| [vercel-labs/agent-browser](https://github.com/vercel-labs/agent-browser) | `agent-browser` — browser automation / QA. Load the real guide with `agent-browser skills get core`. |
| [anthropics/skills](https://github.com/anthropics/skills) | `frontend-design`, `webapp-testing`, `web-artifacts-builder`, `mcp-builder`, `theme-factory`, `canvas-design`, `algorithmic-art`, `doc-coauthoring` |
| [meta/astryx](https://github.com/meta/astryx) | `astryx` — design system / UI library via the `astryx` CLI |
| [WorldFlowAI/everything-claude-code](https://github.com/WorldFlowAI/everything-claude-code) | Skills: `coding-standards`, `frontend-patterns`, `backend-patterns`, `tdd-workflow`, `verification-loop`, `web-security-checklist` (renamed from `security-review`). Agents: `architect`, `planner`, `code-reviewer`, `security-reviewer`, `e2e-runner`, `tdd-guide`, `build-error-resolver`. Commands: `/plan`, `/tdd`, `/e2e`, `/verify`, `/build-fix` |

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
