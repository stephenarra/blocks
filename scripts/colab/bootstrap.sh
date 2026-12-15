#!/bin/bash
# First-time TRELLIS.2 install on a Colab GPU runtime.
# Safe to re-run: it skips conda, the clone, and the trellis2 env when they exist.
set -euo pipefail

if ! command -v conda >/dev/null 2>&1 && [ ! -x /opt/conda/bin/conda ]; then
  curl -fsSL -o /tmp/miniconda.sh https://repo.anaconda.com/miniconda/Miniconda3-py310_24.11.1-0-Linux-x86_64.sh
  bash /tmp/miniconda.sh -b -p /opt/conda
fi
export PATH="/opt/conda/bin:${PATH}"

revision=75fbf0183001ed9876c8dbb35de6b68552ee08bd
if [ ! -d /content/TRELLIS.2/.git ]; then
  git init /content/TRELLIS.2
  git -C /content/TRELLIS.2 fetch --depth 1 https://github.com/microsoft/TRELLIS.2.git "$revision"
  git -C /content/TRELLIS.2 checkout --detach FETCH_HEAD
fi
cd /content/TRELLIS.2
test "$(git rev-parse HEAD)" = "$revision"
git submodule update --init --recursive
# shellcheck disable=SC1091
source /opt/conda/etc/profile.d/conda.sh
if [ ! -x /opt/conda/envs/trellis2/bin/python ]; then
  # --basic only. flash-attn's source build does not match this torch/CUDA pair.
  # shellcheck disable=SC1091
  source ./setup.sh --new-env --basic
fi

bash /content/finish_setup.sh
