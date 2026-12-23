#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

if ! command -v emcc >/dev/null 2>&1; then
  for candidate in "${EMSDK:-}/emsdk_env.sh" "$HOME/emsdk/emsdk_env.sh" "/home/DJ/emsdk/emsdk_env.sh"; do
    if [ -n "$candidate" ] && [ -f "$candidate" ]; then
      # shellcheck disable=SC1090
      source "$candidate" >/dev/null 2>&1
      break
    fi
  done
fi

if [ ! -f build/bench/bench-fusion.js ] || [ ! -f build/bench/bench-loop.js ] || [ ! -f build/bench/bench-simd.js ] || [ ! -f build/bench/bench-baseline.js ]; then
  bash wasm/build.sh
fi

node bench/scripts/run.mjs "$@"
