# Benchmark results

Generated: 2026-12-23T14:01:21.767Z

Environment: Node v26.12.0, linux 7.2.11-arch1-1, x64, 12th Gen Intel(R) Core(TM) i5-1240P

Node.js execution of the built WebAssembly modules. Median of repeated runs; warmup excluded. Checksums must agree across variants for each configuration.

## small: 10 qubits, 32 layers, 8 circuits, 9 runs

| Variant | Description | Median | Min | Max | Speedup vs baseline | Checksum |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| baseline | branching baseline loop | 3.83 ms | 3.41 ms | 4.16 ms | 1.00× | 109.096889 |
| optimized-loop | blocked loop, no fusion, no SIMD | 2.97 ms | 2.33 ms | 3.39 ms | 1.29× | 109.096889 |
| optimized-simd | blocked loop + SIMD, no fusion | 1.80 ms | 1.45 ms | 2.30 ms | 2.13× | 109.096889 |
| optimized-fusion | blocked loop + SIMD + gate fusion | 0.61 ms | 0.58 ms | 0.66 ms | 6.32× | 109.096889 |

Checksums agree: yes

## medium: 12 qubits, 32 layers, 4 circuits, 9 runs

| Variant | Description | Median | Min | Max | Speedup vs baseline | Checksum |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| baseline | branching baseline loop | 2.70 ms | 2.62 ms | 2.87 ms | 1.00× | 133.221116 |
| optimized-loop | blocked loop, no fusion, no SIMD | 2.29 ms | 2.24 ms | 2.51 ms | 1.18× | 133.221116 |
| optimized-simd | blocked loop + SIMD, no fusion | 2.61 ms | 2.56 ms | 2.81 ms | 1.03× | 133.221116 |
| optimized-fusion | blocked loop + SIMD + gate fusion | 1.18 ms | 1.15 ms | 1.28 ms | 2.29× | 133.221116 |

Checksums agree: yes

## large: 14 qubits, 48 layers, 4 circuits, 9 runs

| Variant | Description | Median | Min | Max | Speedup vs baseline | Checksum |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| baseline | branching baseline loop | 15.78 ms | 15.28 ms | 16.32 ms | 1.00× | 12.435957 |
| optimized-loop | blocked loop, no fusion, no SIMD | 13.43 ms | 13.21 ms | 13.70 ms | 1.17× | 12.435957 |
| optimized-simd | blocked loop + SIMD, no fusion | 15.87 ms | 15.70 ms | 16.58 ms | 0.99× | 12.435957 |
| optimized-fusion | blocked loop + SIMD + gate fusion | 7.26 ms | 7.13 ms | 7.85 ms | 2.17× | 12.435957 |

Checksums agree: yes

## xl: 16 qubits, 32 layers, 2 circuits, 7 runs

| Variant | Description | Median | Min | Max | Speedup vs baseline | Checksum |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| baseline | branching baseline loop | 23.05 ms | 22.75 ms | 23.29 ms | 1.00× | 121.831952 |
| optimized-loop | blocked loop, no fusion, no SIMD | 19.72 ms | 19.28 ms | 20.08 ms | 1.17× | 121.831952 |
| optimized-simd | blocked loop + SIMD, no fusion | 22.22 ms | 22.03 ms | 22.96 ms | 1.04× | 121.831952 |
| optimized-fusion | blocked loop + SIMD + gate fusion | 10.32 ms | 9.77 ms | 11.11 ms | 2.23× | 121.831952 |

Checksums agree: yes
