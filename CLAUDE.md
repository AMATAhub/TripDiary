# TripDiary — Claude Code setup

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
