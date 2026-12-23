# Benchmarks

## How to reproduce

```bash
make bench
```

`bench/scripts/run.sh` activates Emscripten if needed, builds the benchmark variants through `wasm/build.sh`, and runs `bench/scripts/run.mjs` under Node. The script writes:

- `bench/results/latest.json` — full data, including every individual timing;
- `bench/results/latest.md` — the tables below.

Every variant runs a warmup followed by the configured timed runs. The median is reported, along with min/max and speedup relative to baseline. All variants must produce agreeing checksums for a configuration or the script exits non-zero.

The benchmark kernel is `qsim_bench_run` in `bench/bench_kernel.c`: each layer applies H, Rz, H to one target, then a controlled X or Z. Three consecutive single-qubit gates on the same target create a fusion opportunity; controlled gates force the pending fused matrix to flush. The final state is reduced to a deterministic checksum.

## Variants

- **baseline** — `engine/src/baseline/baseline.c`, simple branching loops.
- **optimized-loop** — optimized source with `-DQSIM_DISABLE_FUSION`, no SIMD: blocked loops only.
- **optimized-simd** — optimized source with `-DQSIM_DISABLE_FUSION -DQSIM_SIMD -msimd128`: blocked loops plus wasm `f64x2` arithmetic.
- **optimized-fusion** — optimized source with `-DQSIM_SIMD -msimd128`: blocked loops, SIMD and single-qubit gate fusion.

## Recorded results

Environment: Node v26.12.0, Linux 7.2.11 x64, Intel Core i5-1240P, 2026-12-23.

### Small: 10 qubits, 32 layers, 8 circuits, 9 runs

| Variant | Median | Min | Max | Speedup | Checksum |
| --- | ---: | ---: | ---: | ---: | ---: |
| baseline | 3.83 ms | 3.41 ms | 4.16 ms | 1.00× | 109.096889 |
| optimized-loop | 2.97 ms | 2.33 ms | 3.39 ms | 1.29× | 109.096889 |
| optimized-simd | 1.80 ms | 1.45 ms | 2.30 ms | 2.13× | 109.096889 |
| optimized-fusion | 0.61 ms | 0.58 ms | 0.66 ms | 6.32× | 109.096889 |

### Medium: 12 qubits, 32 layers, 4 circuits, 9 runs

| Variant | Median | Min | Max | Speedup | Checksum |
| --- | ---: | ---: | ---: | ---: | ---: |
| baseline | 2.70 ms | 2.62 ms | 2.87 ms | 1.00× | 133.221116 |
| optimized-loop | 2.29 ms | 2.24 ms | 2.51 ms | 1.18× | 133.221116 |
| optimized-simd | 2.61 ms | 2.56 ms | 2.81 ms | 1.03× | 133.221116 |
| optimized-fusion | 1.18 ms | 1.15 ms | 1.28 ms | 2.29× | 133.221116 |

### Large: 14 qubits, 48 layers, 4 circuits, 9 runs

| Variant | Median | Min | Max | Speedup | Checksum |
| --- | ---: | ---: | ---: | ---: | ---: |
| baseline | 15.78 ms | 15.28 ms | 16.32 ms | 1.00× | 12.435957 |
| optimized-loop | 13.43 ms | 13.21 ms | 13.70 ms | 1.17× | 12.435957 |
| optimized-simd | 15.87 ms | 15.70 ms | 16.58 ms | 0.99× | 12.435957 |
| optimized-fusion | 7.26 ms | 7.13 ms | 7.85 ms | 2.17× | 12.435957 |

### XL: 16 qubits, 32 layers, 2 circuits, 7 runs

| Variant | Median | Min | Max | Speedup | Checksum |
| --- | ---: | ---: | ---: | ---: | ---: |
| baseline | 23.05 ms | 22.75 ms | 23.29 ms | 1.00× | 121.831952 |
| optimized-loop | 19.72 ms | 19.28 ms | 20.08 ms | 1.17× | 121.831952 |
| optimized-simd | 22.22 ms | 22.03 ms | 22.96 ms | 1.04× | 121.831952 |
| optimized-fusion | 10.32 ms | 9.77 ms | 11.11 ms | 2.23× | 121.831952 |

## Interpretation

- **Fusion is the main win.** In the medium/large/XL configurations it removes roughly two thirds of the state passes for this workload, producing a consistent 2.2–2.3× speedup.
- **Blocking alone helps modestly** (about 1.17–1.29×) by removing the per-basis bit test and improving locality. The small configuration is more sensitive to startup and timing noise.
- **SIMD alone is not reliably faster.** The kernels are memory-bandwidth-heavy, and loading/storing 128-bit complex values for every pair adds overhead. SIMD shows a benefit in the smallest configuration and is roughly neutral at larger sizes. It remains part of the production build because it helps where the data fits cache and because fusion still benefits from vector arithmetic.
- **Checksums agree exactly or within about 1e-13** across every variant. Fusion changes floating-point operation order slightly, which is visible only as expected rounding.
- **These are classical simulation timings.** No claim is made about quantum hardware or algorithmic quantum speedup.

Browser timings in the Speed race screen will differ from these Node numbers because of the browser’s WebAssembly runtime, CPU frequency policy, background tabs and thermal state. The screen reports medians of alternating runs and verifies checksum agreement before presenting the comparison.
