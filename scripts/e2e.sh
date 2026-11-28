#!/usr/bin/env bash
# E2E 실행기: 기계 전체에서 브라우저 테스트는 한 번에 하나만 돌아요(CPU 4개).
# 다른 실행이 돌고 있으면 끝날 때까지 기다렸다가 시작해요.
#   bash scripts/e2e.sh [playwright 인자...]
#   E2E_PORT=4201 bash scripts/e2e.sh tests/e2e/home.spec.ts
set -euo pipefail
LOCK="${TMPDIR:-/tmp}/ttotteona-e2e.lock"
WORKERS="${E2E_WORKERS:-3}"
exec 9>"$LOCK"
if ! flock -n 9; then
  echo "[e2e] 다른 브라우저 테스트가 끝나길 기다려요…" >&2
  flock 9
fi
echo "[e2e] 시작 (workers=$WORKERS, port=${E2E_PORT:-4173})" >&2
npx playwright test --trace off --workers="$WORKERS" "$@"
