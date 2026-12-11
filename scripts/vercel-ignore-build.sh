#!/usr/bin/env bash
# Vercel "Ignored Build Step" (vercel.json ignoreCommand), 2026-12-11 소유자 결정.
# 마지막으로 배포한 커밋 이후 웹 화면에 들어가지 않는 파일만 바뀌었으면 빌드를 건너뛰어요.
# Vercel 규칙: exit 0 = 건너뛰기, exit 1 = 빌드.
# 비교할 커밋을 모르거나 받아 오지 못하면 항상 빌드해요(안전한 쪽).
set -u

prev="${VERCEL_GIT_PREVIOUS_SHA:-}"
if [ -z "$prev" ]; then
  echo "비교할 이전 배포가 없어요 → 빌드"
  exit 1
fi
if ! git cat-file -e "${prev}^{commit}" 2>/dev/null; then
  git fetch -q --depth=100 origin "$prev" 2>/dev/null || true
fi
if ! git cat-file -e "${prev}^{commit}" 2>/dev/null; then
  echo "이전 배포 커밋 ${prev}을 찾지 못했어요 → 빌드"
  exit 1
fi

# 웹 빌드 결과와 상관없는 경로: 문서, 테스트, 네이티브 앱, 저장소 설정
if git diff --quiet "$prev" HEAD -- . \
  ':(exclude)docs/**' \
  ':(exclude)**/*.md' \
  ':(exclude)tests/**' \
  ':(exclude)playwright.config.ts' \
  ':(exclude)playwright.cloud.config.ts' \
  ':(exclude)mobile/**' \
  ':(exclude).github/**' \
  ':(exclude).claude/**' \
  ':(exclude)legacy/**'; then
  echo "문서·테스트·앱(mobile)만 바뀌었어요 → 빌드 건너뛰기"
  exit 0
fi
echo "웹에 들어가는 파일이 바뀌었어요 → 빌드"
exit 1
