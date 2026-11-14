#!/usr/bin/env bash
# Installs the CLIs that the skills in .claude/skills depend on.
set -euo pipefail
command -v agent-browser >/dev/null || npm i -g agent-browser
command -v astryx >/dev/null || npm i -g @astryxdesign/cli
# Use the pre-installed Chromium in Claude Code cloud containers; elsewhere download Chrome for Testing.
if [ ! -x /opt/pw-browsers/chromium ]; then agent-browser install; fi
