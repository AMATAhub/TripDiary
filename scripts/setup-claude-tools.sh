#!/usr/bin/env bash
# Installs the CLIs that the skills in .claude/skills depend on.
set -euo pipefail
command -v agent-browser >/dev/null || npm i -g agent-browser
command -v astryx >/dev/null || npm i -g @astryxdesign/cli
# EAS CLI builds and submits the Expo app in mobile/ (docs/PLATFORMS.md §4).
command -v eas >/dev/null || npm i -g eas-cli
# Download the current Chrome for Testing for agent-browser (no-op when already installed).
# The Chromium pre-installed in Claude Code cloud containers lags behind stable releases.
agent-browser install
