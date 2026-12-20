#!/usr/bin/env bash
# Kick off one A100 (1024) TRELLIS batch from any directory.
# HTTP 502/503/504 while allocating is capacity: the driver waits and retries
# until a session exists. A timeout, a rejected accelerator, or a live session
# still stops the run.
#
# Usage:
#   scripts/colab/run_a100.sh                         # batch "a100", retry A100 capacity
#   scripts/colab/run_a100.sh --dry-run               # show cached/generate, no GPU
#   scripts/colab/run_a100.sh --only rabbit           # single asset
#   scripts/colab/run_a100.sh --batch a100_pending    # another batch from batch.json
#
# Requirements: signed-in colab CLI, Node with sharp, and HF_TOKEN (or
# HF_TOKEN_FILE, or HF_TOKEN= in root .env.local) with DINOv3 access.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$root"

if [ -z "${COLAB:-}" ]; then
  if command -v colab >/dev/null 2>&1; then
    COLAB="$(command -v colab)"
  else
    COLAB="$HOME/tools/colab-cli/bin/colab"
  fi
fi
export COLAB
if [ ! -x "$COLAB" ]; then
  echo "colab CLI not found at $COLAB (set COLAB=/path/to/colab)" >&2
  exit 1
fi

needs_token=1
for arg in "$@"; do
  case "$arg" in
    --dry-run) needs_token=0 ;;
  esac
done

if [ "$needs_token" = 1 ]; then
  token_ready=0
  if [ -n "${HF_TOKEN:-}" ]; then
    token_ready=1
  elif [ -n "${HF_TOKEN_FILE:-}" ] && [ -s "$HF_TOKEN_FILE" ]; then
    token_ready=1
  elif [ -f .env.local ] && grep -Eq '^[[:space:]]*HF_TOKEN=.+' .env.local; then
    token_ready=1
  fi
  if [ "$token_ready" = 0 ]; then
    if [ -t 0 ]; then
      printf 'HuggingFace read token (DINOv3 access required, input hidden): ' >&2
      IFS= read -rs token || true
      printf '\n' >&2
      if [ -z "$token" ]; then
        echo "No token entered. Set HF_TOKEN, HF_TOKEN_FILE, or HF_TOKEN= in .env.local." >&2
        exit 1
      fi
      export HF_TOKEN="$token"
      umask 077
      HF_TOKEN_NEW="$token" python3 - <<'PY'
import os
from pathlib import Path
path = Path(".env.local")
lines = []
if path.exists():
    lines = [
        line for line in path.read_text().splitlines()
        if not line.strip().startswith("HF_TOKEN=")
    ]
lines.append("HF_TOKEN=" + os.environ["HF_TOKEN_NEW"])
path.write_text("\n".join(lines) + "\n")
path.chmod(0o600)
PY
      unset token HF_TOKEN_NEW
      echo "Saved HF_TOKEN to .env.local (owner-only; gitignored)." >&2
    else
      echo "Missing HF_TOKEN. Set HF_TOKEN or HF_TOKEN_FILE, or add HF_TOKEN=... to .env.local." >&2
      exit 1
    fi
  fi
fi

# Refuse to start a second allocation while a session is still alive.
sessions="$("$COLAB" sessions 2>&1 || true)"
if ! printf '%s\n' "$sessions" | grep -qi "no active sessions"; then
  if [ "${ALLOW_ACTIVE_SESSION:-0}" != "1" ]; then
    echo "Active Colab session(s) found:" >&2
    printf '%s\n' "$sessions" >&2
    echo "Stop them with: $COLAB stop -s <name>   (or set ALLOW_ACTIVE_SESSION=1)" >&2
    exit 1
  fi
fi

has_selection=0
has_tier=0
for arg in "$@"; do
  case "$arg" in
    --batch|--batch=*|--only|--only=*) has_selection=1 ;;
    --tier|--tier=*) has_tier=1 ;;
  esac
done

final=()
if [ "$has_selection" = 0 ]; then
  final+=(--batch a100)
fi
if [ "$#" -gt 0 ]; then
  final+=("$@")
fi
if [ "$has_tier" = 0 ]; then
  final+=(--tier 1024)
fi

exec python3 -B "$root/scripts/colab/batch.py" "${final[@]}"
