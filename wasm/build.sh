#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

EMCC="${EMCC:-emcc}"
OUT="$ROOT/web/public/wasm"
BENCH_OUT="$ROOT/build/bench"
mkdir -p "$OUT" "$BENCH_OUT"

COMMON=(
  -std=c11 -O3
  -Iengine/include -Iengine/src
  -sMODULARIZE=1
  -sEXPORT_ES6=1
  -sEXPORT_NAME=createQsimModule
  -sENVIRONMENT=web,worker,node
  -sALLOW_MEMORY_GROWTH=1
  -sINITIAL_MEMORY=33554432
  -sSTACK_SIZE=1048576
  -sFILESYSTEM=0
  -sEXPORTED_FUNCTIONS=_malloc,_free,_qsim_create,_qsim_destroy,_qsim_reset,_qsim_apply_1q,_qsim_apply_controlled,_qsim_phase_flip,_qsim_probabilities,_qsim_sample,_qsim_state,_qsim_bench_run
  -sEXPORTED_RUNTIME_METHODS=HEAPF64
)

build_one() {
  local src="$1" out_js="$2"
  shift 2
  echo "  emcc $(basename "$out_js")"
  "$EMCC" "${COMMON[@]}" "$@" "$src" bench/bench_kernel.c -o "$out_js"
}

echo "Building WASM modules with $("$EMCC" --version | head -1)"

if ! command -v "$EMCC" >/dev/null 2>&1; then
  echo "emcc not found; activate Emscripten first" >&2
  exit 1
fi

build_one engine/src/baseline/baseline.c "$OUT/qsim-baseline.js"

if [ -f engine/src/optimized/optimized.c ]; then
  build_one engine/src/optimized/optimized.c "$OUT/qsim-optimized-scalar.js"
  build_one engine/src/optimized/optimized.c "$OUT/qsim-optimized-simd.js" \
    -DQSIM_SIMD -msimd128
else
  echo "  optimized engine not present yet; skipping optimized web builds"
fi

if [ -f engine/src/optimized/optimized.c ]; then
  build_one engine/src/baseline/baseline.c "$BENCH_OUT/bench-baseline.js"
  build_one engine/src/optimized/optimized.c "$BENCH_OUT/bench-loop.js" \
    -DQSIM_DISABLE_FUSION
  build_one engine/src/optimized/optimized.c "$BENCH_OUT/bench-simd.js" \
    -DQSIM_DISABLE_FUSION -DQSIM_SIMD -msimd128
  build_one engine/src/optimized/optimized.c "$BENCH_OUT/bench-fusion.js" \
    -DQSIM_SIMD -msimd128
fi

echo "WASM build complete"
