# Claude Code 환경 재현 가이드

TripDiary에서 만든 Claude Code 환경(스킬, 에이전트, 명령, CLI, 클라우드 환경, 커넥터)을 다른 프로젝트에 그대로 옮기기 위한 문서예요. 이 파일 하나만 새 프로젝트에 복사하면 돼요.

## 0. 사용법

**Claude에게 맡길 때:** 이 파일을 새 프로젝트의 `docs/`에 넣고 이렇게 말하세요.

> `docs/CLAUDE_ENV_SETUP.md`대로 이 프로젝트의 Claude Code 환경을 구성하고, 마지막의 검증 체크리스트까지 확인해줘.

**직접 할 때:** 프로젝트 루트에서 아래 명령을 실행하세요. 문서 안의 `~~~bash` 블록(2절)만 꺼내서 실행해요.

```bash
awk '/^~~~bash$/{f=1;next} /^~~~$/{f=0} f' docs/CLAUDE_ENV_SETUP.md > /tmp/claude-bootstrap.sh
bash /tmp/claude-bootstrap.sh
```

그다음 3절(클라우드 환경)과 4절(커넥터)은 claude.ai 화면에서 직접 설정해야 해요. 저장소 파일로는 바꿀 수 없는 부분이에요.

## 1. 구성 요약

| 구분 | 항목 | 출처 |
| --- | --- | --- |
| 스킬 (8) | `frontend-design`, `webapp-testing`, `web-artifacts-builder`, `mcp-builder`, `theme-factory`, `canvas-design`, `algorithmic-art`, `doc-coauthoring` | [anthropics/skills](https://github.com/anthropics/skills) `skills/` |
| 스킬 (1) | `agent-browser` (브라우저 자동화·QA, 실제 가이드는 CLI가 제공) | [vercel-labs/agent-browser](https://github.com/vercel-labs/agent-browser) `skills/agent-browser` |
| 스킬 (1) | `astryx` (디자인 시스템·UI 라이브러리) | [meta/astryx](https://github.com/meta/astryx) `plugins/astryx/skills/astryx` |
| 스킬 (6) | `coding-standards`, `frontend-patterns`, `backend-patterns`, `tdd-workflow`, `verification-loop`, `web-security-checklist` | [WorldFlowAI/everything-claude-code](https://github.com/WorldFlowAI/everything-claude-code) `skills/` |
| 에이전트 (7) | `architect`, `planner`, `code-reviewer`, `security-reviewer`, `e2e-runner`, `tdd-guide`, `build-error-resolver` | everything-claude-code `agents/` |
| 명령 (5) | `/plan`, `/tdd`, `/e2e`, `/verify`, `/build-fix` | everything-claude-code `commands/` |
| CLI (2) | `agent-browser` (npm `agent-browser`), `astryx` (npm `@astryxdesign/cli`) | npm 전역 설치 |
| 브라우저 | Chrome for Testing 최신판 (`agent-browser install`) | Google |

**업스트림과 다르게 손본 곳 (스크립트가 자동으로 적용해요)**

1. `agent-browser/SKILL.md`: `hidden: true` 줄을 지웠어요. 이 줄이 있으면 스킬 목록에 보이지 않아요.
2. `agent-browser`, `astryx`: 각 저장소 루트의 `LICENSE`를 스킬 폴더에 복사했어요.
3. `verification-loop/SKILL.md`: 업스트림 파일에 front matter(`name`, `description`)가 없어서 추가했어요.
4. `security-review`를 `web-security-checklist`로 이름을 바꿨어요. 내장 `/security-review` 명령과 이름이 겹치기 때문이에요.

**일부러 복사하지 않은 것:** anthropics/skills의 `docx`, `pdf`, `pptx`, `xlsx`, `skill-creator`, `claude-api`는 Claude에 이미 내장돼 있어서 넣지 않았어요.

**확인한 버전 (2026-11-14):** agent-browser 0.43.0, astryx CLI 0.7.16, Chrome for Testing 157.0.8103.78. 스킬 파일은 아래 스크립트의 커밋 SHA로 고정돼 있어서 언제 실행해도 같은 내용이 나와요. CLI와 Chrome은 실행할 때의 최신판을 받아요.

## 2. Bootstrap 스크립트

프로젝트 루트에서 실행하세요. 다시 실행해도 같은 결과가 나와요. 기존 `CLAUDE.md`가 있으면 덮어쓰지 않고 끝에 섹션을 덧붙여요. Linux와 macOS에서 동작하고, `git`, `npm`, `bash`가 필요해요.

~~~bash
#!/usr/bin/env bash
# Recreates the TripDiary Claude Code setup (.claude skills/agents/commands,
# CLI setup script, CLAUDE.md section) in the current project.
set -euo pipefail

# Upstream sources, pinned to the commits TripDiary was built from.
SOURCES="
vercel-labs/agent-browser f18b8bb5275ea2be22fca5e6856886827468f41e
anthropics/skills 1780c5e5a552fd4d1c9d6a7b0cab26b0c2bef064
meta/astryx 335a1729836ce5c0afa3613915c5d7c2ca01f7cf
WorldFlowAI/everything-claude-code 432485ba6b92c14fb357276a98957f348bcff9ee
"

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

echo "$SOURCES" | while read -r repo sha; do
  [ -n "$repo" ] || continue
  dir="$tmp/${repo##*/}"
  git init -q "$dir"
  git -C "$dir" fetch -q --depth 1 "https://github.com/$repo.git" "$sha"
  git -C "$dir" checkout -q FETCH_HEAD
  echo "fetched $repo@${sha:0:7}"
done

SK=.claude/skills
mkdir -p "$SK" .claude/agents .claude/commands

put() { rm -rf "${SK:?}/$2"; cp -R "$1" "$SK/$2"; }
sedi() { sed -i.bak "$1" "$2" && rm -f "$2.bak"; }  # portable sed -i (GNU/BSD)

# anthropics/skills
for s in frontend-design webapp-testing web-artifacts-builder mcp-builder \
         theme-factory canvas-design algorithmic-art doc-coauthoring; do
  put "$tmp/skills/skills/$s" "$s"
done

# vercel-labs/agent-browser: unhide it so it shows in the skill list
put "$tmp/agent-browser/skills/agent-browser" agent-browser
sedi '/^hidden: true$/d' "$SK/agent-browser/SKILL.md"
cp "$tmp/agent-browser/LICENSE" "$SK/agent-browser/LICENSE"

# meta/astryx
put "$tmp/astryx/plugins/astryx/skills/astryx" astryx
cp "$tmp/astryx/LICENSE" "$SK/astryx/LICENSE"

# WorldFlowAI/everything-claude-code
E="$tmp/everything-claude-code"
for s in coding-standards frontend-patterns backend-patterns tdd-workflow verification-loop; do
  put "$E/skills/$s" "$s"
done
# Renamed so it does not clash with the built-in /security-review command
put "$E/skills/security-review" web-security-checklist
sedi 's/^name: security-review$/name: web-security-checklist/' "$SK/web-security-checklist/SKILL.md"
# Upstream verification-loop has no front matter, so Claude cannot list it
VL="$SK/verification-loop/SKILL.md"
if [ "$(head -n 1 "$VL")" != "---" ]; then
  { printf '%s\n' '---' 'name: verification-loop' \
      'description: Run a build, type-check, lint, test and security verification pass after completing a feature or significant code change, before opening a PR.' \
      '---' ''
    cat "$VL"; } > "$VL.new" && mv "$VL.new" "$VL"
fi
for a in architect planner code-reviewer security-reviewer e2e-runner tdd-guide build-error-resolver; do
  cp "$E/agents/$a.md" .claude/agents/
done
for c in plan tdd e2e verify build-fix; do
  cp "$E/commands/$c.md" .claude/commands/
done

# CLI setup script (also used by the cloud environment, see section 3)
mkdir -p scripts
cat > scripts/setup-claude-tools.sh <<'EOF'
#!/usr/bin/env bash
# Installs the CLIs that the skills in .claude/skills depend on.
set -euo pipefail
command -v agent-browser >/dev/null || npm i -g agent-browser
command -v astryx >/dev/null || npm i -g @astryxdesign/cli
# Download the current Chrome for Testing for agent-browser (no-op when already installed).
# The Chromium pre-installed in Claude Code cloud containers lags behind stable releases.
agent-browser install
EOF
chmod +x scripts/setup-claude-tools.sh

# CLAUDE.md section (appended once, never overwrites the file)
if ! grep -q 'CLAUDE-ENV:START' CLAUDE.md 2>/dev/null; then
  [ -s CLAUDE.md ] && printf '\n' >> CLAUDE.md
  cat >> CLAUDE.md <<'EOF'
<!-- CLAUDE-ENV:START (see docs/CLAUDE_ENV_SETUP.md) -->
## Claude Code setup

### Installed skills (`.claude/skills`)

| Source | Skills |
| --- | --- |
| [vercel-labs/agent-browser](https://github.com/vercel-labs/agent-browser) | `agent-browser` — browser automation / QA. Load the real guide with `agent-browser skills get core`. |
| [anthropics/skills](https://github.com/anthropics/skills) | `frontend-design`, `webapp-testing`, `web-artifacts-builder`, `mcp-builder`, `theme-factory`, `canvas-design`, `algorithmic-art`, `doc-coauthoring` |
| [meta/astryx](https://github.com/meta/astryx) | `astryx` — design system / UI library via the `astryx` CLI |
| [WorldFlowAI/everything-claude-code](https://github.com/WorldFlowAI/everything-claude-code) | Skills: `coding-standards`, `frontend-patterns`, `backend-patterns`, `tdd-workflow`, `verification-loop`, `web-security-checklist` (renamed from `security-review`). Agents: `architect`, `planner`, `code-reviewer`, `security-reviewer`, `e2e-runner`, `tdd-guide`, `build-error-resolver`. Commands: `/plan`, `/tdd`, `/e2e`, `/verify`, `/build-fix` |

docx/pdf/pptx/xlsx/skill-creator/claude-api from anthropics/skills are not copied because they are already built in.

### Tool setup

Run `scripts/setup-claude-tools.sh` once per machine (installs `agent-browser` and `astryx` CLIs).

The script also runs `agent-browser install`, which downloads the current Chrome for Testing; agent-browser finds it automatically, so do not set `AGENT_BROWSER_EXECUTABLE_PATH` (the Chromium pre-installed at `/opt/pw-browsers/chromium` in cloud containers is outdated).

In Claude Code cloud containers, also set:

```bash
export AGENT_BROWSER_ARGS=--no-sandbox
export AGENT_BROWSER_CA_CERT=/root/.ccr/ca-bundle.crt
```
<!-- CLAUDE-ENV:END -->
EOF
fi

# Install the CLIs and Chrome now
bash scripts/setup-claude-tools.sh

echo
echo "skills:   $(ls "$SK" | wc -l | tr -d ' ') (expected 16)"
echo "agents:   $(ls .claude/agents | wc -l | tr -d ' ') (expected 7)"
echo "commands: $(ls .claude/commands | wc -l | tr -d ' ') (expected 5)"
echo "Done. Commit .claude/, scripts/setup-claude-tools.sh and CLAUDE.md."
~~~

## 3. 클라우드 환경 설정 (claude.ai)

Claude Code 클라우드 세션을 쓸 때만 필요해요. 세션 제목 표시줄의 클라우드 환경 메뉴에서 **Edit**로 들어가거나, 새 환경을 만들어서 설정하세요.

| 항목 | 값 |
| --- | --- |
| 범위 | Personal |
| 네트워크 | Unrestricted. 필요한 호스트만 허용하려면 Limited로 두고 `github.com`, `storage.googleapis.com`(Chrome 다운로드)을 허용하세요. 패키지 레지스트리는 기본으로 허용돼요. |
| 환경 변수 | `AGENT_BROWSER_ARGS=--no-sandbox`<br>`AGENT_BROWSER_CA_CERT=/root/.ccr/ca-bundle.crt` |
| 설정하면 안 되는 변수 | `AGENT_BROWSER_EXECUTABLE_PATH`. 컨테이너에 미리 설치된 오래된 Chromium으로 고정돼 버려요. |
| 저장소 | 새 프로젝트 저장소를 Repositories에 추가하세요. 이 저장소로 세션을 열 때 이 환경이 연결돼요. |

**Setup script** (아래 내용을 그대로 붙여 넣으세요)

```bash
command -v agent-browser >/dev/null || npm i -g agent-browser
command -v astryx >/dev/null || npm i -g @astryxdesign/cli
agent-browser install
```

저장소 파일(`scripts/setup-claude-tools.sh`)을 부르지 않고 직접 설치하게 한 건 의도한 거예요. 기본 브랜치에 아직 스크립트가 머지되지 않았거나 폴더 이름의 대소문자가 다르면, 저장소 스크립트를 부르는 방식은 아무 일도 하지 않고 넘어가요. TripDiary에서 실제로 `TripDiary/`와 `tripdiary/`가 달라서 CLI가 설치되지 않은 적이 있어요.

**API 키·토큰:** 환경 변수는 평문으로 저장돼요. 키는 환경 설정의 **Network secrets**에 넣는 걸 권장해요. TripDiary 환경에는 `EXPO_TOKEN`이 환경 변수로 들어 있어요. 새 프로젝트에도 필요하면 값을 직접 입력하세요. 값은 이 문서에 적지 않았어요.

## 4. 커넥터 (MCP)

TripDiary 세션에 연결돼 있던 커넥터예요. claude.ai 계정 단위로 연결되는 것이라 저장소에 저장되지 않아요. 같은 계정이면 새 프로젝트에도 그대로 따라와요. 다른 계정이거나 빠진 게 있으면 https://claude.ai/customize/connectors 에서 연결하고, 새 세션을 시작해야 반영돼요.

| 커넥터 | 용도 |
| --- | --- |
| GitHub | 저장소 읽기·쓰기, PR, 이슈, Actions |
| Vercel | 배포, 로그, 도메인, 환경 변수, 프로젝트 설정 |
| Expo | EAS 빌드·제출, 시뮬레이터, 스토어 리뷰, 에러 모니터링 |
| Context7 | 라이브러리·프레임워크 최신 문서 조회 |
| Claude Docs | 공유·편집용 문서 작성 |
| Claude Artifacts | HTML 페이지(artifact) 게시 |

**프로젝트 전용 MCP 서버가 필요할 때:** 저장소 루트의 `.mcp.json`에 커밋하세요. 로컬에서 `claude mcp add`로 추가한 서버는 클라우드 세션에 따라오지 않아요. TripDiary는 `.mcp.json`을 쓰지 않아요.

## 5. 따로 설치할 필요 없는 것

- **Claude 내장 스킬:** `docx`, `pdf`, `pptx`, `xlsx`, `skill-creator`, `claude-api` 등이에요.
- **클라우드 컨테이너에 미리 설치된 것:** Node.js, Playwright와 Chromium(`/opt/pw-browsers/chromium`)이에요. Playwright 테스트는 이 Chromium을 그대로 써요. agent-browser만 최신 Chrome을 따로 받아요.

## 6. 검증 체크리스트

새 프로젝트에서 bootstrap을 실행한 뒤, 그리고 클라우드 환경을 설정하고 처음 연 새 세션에서 확인하세요.

```bash
which agent-browser astryx                 # 두 경로가 모두 나와야 해요
agent-browser --version; astryx --version
env | grep AGENT_BROWSER                   # ARGS, CA_CERT만 있고 EXECUTABLE_PATH는 없어야 해요
agent-browser open https://example.com && agent-browser snapshot | head -5 && agent-browser close
agent-browser skills get core | head -3    # 사용 가이드가 나와야 해요
ls .claude/skills | wc -l                  # 16
ls .claude/agents | wc -l                  # 7
ls .claude/commands | wc -l                # 5
```

- 스냅샷에 "Example Domain" 페이지 내용이 나오고, Chrome이 오래됐다는 경고가 없어야 해요.
- Claude의 스킬 목록에 16개 스킬과 `/plan`, `/tdd`, `/e2e`, `/verify`, `/build-fix`가 보여야 해요.
- 4절의 커넥터 도구가 세션에 보여야 해요. 보이지 않으면 연결한 뒤 새 세션을 시작했는지 확인하세요.
