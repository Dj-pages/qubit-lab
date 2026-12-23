# Qubit Lab

A classical quantum circuit simulator written in C11, compiled to WebAssembly, and wrapped in a TypeScript browser playground. Everything runs locally in the browser: there is no backend, no network request for computation, and no quantum hardware involved.

**Live site:** https://dj-pages.github.io/qubit-lab/

![Quantum search screen](docs/screenshots/search.png)

## What is in the app

### 1. Quantum search

- A 64 × 64 grid of 4,096 boxes backed by a 12-qubit state vector.
- Hide one box by clicking, tapping or dragging on the grid, then step or play through 50 Grover rounds.
- Brightness encodes probability; the hidden box is outlined in gold. A zoomed loupe appears while selecting on the grid.
- Playback speed from 1 to 16 rounds per second, step, reset, and hide-random controls.
- Displays the hidden-box probability, a classical linear-search comparison, and an explicit explanation of the simulated oracle.

### 2. Circuit builder

- One to eight qubits, 1 to 32 time steps, up to 256 gates.
- Gates: H, X, Y, Z, S, T, Rx, Ry, Rz, CNOT and CZ.
- Place gates by dragging from the palette or by selecting a tool and clicking a cell. CNOT/CZ use control-then-target clicks in the same column.
- Qubit-count selector, preset circuits, add-column, select/delete, undo, clear, keyboard Escape/Delete, and rotation-angle editing.
- Final probability bars coloured by phase, with a text phase/probability/amplitude readout for accessibility.
- 1,000-shot measurement through the engine’s `qsim_sample`.
- URL-hash share links with strict validation in both directions.

### 3. Speed race

- Baseline engine versus a strict optimized build (no silent fallback).
- Configurable qubits, layers, circuits per run and number of runs.
- Each timed run is repeated until both engines take at least 50 ms; the calibrated repeat count is shared by baseline and optimized and displayed on screen.
- Alternating run order, medians and min/max, normalized bars, speedup, and checksum comparison proving both builds computed the same state up to floating-point rounding.

![Circuit builder](docs/screenshots/builder.png)
![Speed race](docs/screenshots/race.png)

## Claims and limitations

- This is a **classical double-precision state-vector simulation**, not a quantum computer or a quantum simulator running on quantum hardware.
- The search screen’s oracle is simulated: the program knows the hidden index and passes it to a phase flip. A real Grover oracle would recognise a solution without the author handing over the answer.
- Grover round counts and classical-search averages explain the algorithm; they are **not** a measured runtime speedup.
- The race compares two C/WebAssembly builds of the same classical benchmark. A faster simulation is an optimization result, not a quantum speedup.
- The engine supports up to 20 qubits; the editor intentionally caps circuits at 8 qubits so probability bars and the grid remain usable. There is no noise model, mid-circuit measurement, arbitrary unitary editor, or hardware backend.

## Quick start

Prerequisites:

- Node.js 24 or newer (developed with Node 26).
- Emscripten SDK (`emcc`). The committed WASM artifacts were built with Emscripten 7.0.5.
- Python 3.11 and Qiskit only for the reference tests.

```bash
# Activate Emscripten in your shell first if emcc is not already on PATH:
# source "$HOME/emsdk/emsdk_env.sh"

npm ci
make wasm                 # rebuild qsim-baseline, qsim-optimized-scalar, qsim-optimized-simd
npm run dev               # http://localhost:5173
```

Production build:

```bash
npm run build             # typecheck + Vite build into dist/
npm run preview
```

Fully offline bundle:

```bash
make offline              # dist-offline/ plus dist-offline/qc-offline.tar.gz
python3 -m http.server 8080 --directory dist-offline
```

The offline bundle has no CDN, font, analytics or network dependency. It must be served over HTTP because module workers and WebAssembly loading do not work from `file://`.

## Commands

| Command | Purpose |
| --- | --- |
| `make test` | Build and run C tests for baseline, optimized, no-fusion optimized, and ASan/UBSan baseline |
| `make test-wasm` | Build all WASM modules and run `tests/wasm/parity.mjs` |
| `make reference-all` | Compare both C engines with Qiskit on 500 seeded random circuits and all four presets |
| `make reference-presets` | Check the four editor presets against Qiskit for both engines |
| `make bench` | Build benchmark variants and write `bench/results/latest.{json,md}` |
| `make web-deps` / `npm ci` | Install web dependencies |
| `make web-build` / `npm run build` | Typecheck, bundle the frontend and copy WASM assets |
| `make web-test` / `npm test` | Run Vitest unit tests |
| `make web-e2e` / `npm run test:e2e` | Run Playwright end-to-end tests |
| `npm run screenshots` | Regenerate the screenshots in `docs/screenshots/` from the production build |
| `make offline` | Produce the static offline bundle and tarball |
| `make all` | C tests, WASM parity, Qiskit checks, typecheck, production build and unit tests |
| `make clean` | Remove build, dist and offline output |

Python reference environment:

```bash
python3.11 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

## Engine

The public contract is in [`engine/include/qsim.h`](engine/include/qsim.h). Key conventions:

- State is `2^n` complex amplitudes as interleaved doubles `[re_0, im_0, re_1, im_1, ...]`.
- Qubit 0 is the least-significant bit of the basis index, matching Qiskit’s little-endian ordering.
- Two-by-two matrices use row-major interleaved layout.
- Qubit counts are 1–20. Invalid arguments return `QSIM_ERR_INVALID_ARGUMENT` or `QSIM_ERR_OUT_OF_MEMORY`; safe behaviour for null/void/sample calls is documented at each declaration.
- Supported operations: arbitrary 1q matrix, controlled matrix, phase flip on a basis index, probabilities, sampling from a supplied random number in `[0,1)`, state access and reset.

### Baseline and optimized builds

- `engine/src/baseline/baseline.c` is the readable reference implementation and stays frozen for comparison.
- `engine/src/optimized/optimized.c` implements the same API with:
  - stride-blocked loops over target-qubit pairs instead of a bit test per basis index;
  - optional wasm `f64x2` SIMD complex arithmetic (`-DQSIM_SIMD -msimd128`);
  - fused consecutive single-qubit gates on the same target, flushed before any controlled gate, phase flip, reset or state observation.
- `QSIM_DISABLE_FUSION` removes fusion for benchmark decomposition.
- The committed variants are `qsim-baseline`, `qsim-optimized-scalar` (fusion, no SIMD) and `qsim-optimized-simd` (fusion + SIMD). The worker tries SIMD, then scalar, then baseline for the editor/search. The race requires an optimized module and fails loudly if neither loads.

## Web architecture

- Vanilla TypeScript + Vite; no UI framework and no runtime dependencies.
- `web/src/engine/engineClient.ts` owns a module worker and request IDs.
- `web/src/engine/engine.worker.ts` serializes requests, loads WASM modules, validates operations, applies gates, captures probability snapshots and transfers typed arrays back to the main thread.
- Search and builder use the optimized engine when available and fall back to baseline while displaying the engine name. The race uses a strict optimized loader.
- `web/src/ui/search.ts`: 64×64 canvas rendering, pointer selection, loupe, playback interpolation and statistics.
- `web/src/ui/builder.ts`: circuit state, drag/tap placement, undo, share links, live simulation, probability bars, phase text and measurement.
- `web/src/ui/race.ts`: benchmark configuration, running results, normalized bars and checksum verification.

## Share-link format

The circuit is encoded in the URL hash as base64url JSON:

```json
{
  "v": 1,
  "n": 2,
  "c": 8,
  "o": [
    ["h", 0, 0],
    ["cx", 0, 1, 1],
    ["rx", 0, 2, 1.57]
  ]
}
```

Operations are `[gate, target, col]` for fixed 1q gates, `[rotation, target, col, theta]` for Rx/Ry/Rz, and `[cx|cz, control, target, col]` for controlled gates. Decoding checks version, qubit and column bounds, gate names, finite angle bounds, operation count, base64url shape, UTF-8 and overlapping wires before the circuit is accepted. Links are validated input, not a security boundary or a signature.

## Verification

- **C tests:** engine semantics, every gate, invalid arguments, sampling boundaries and sanitizers.
- **Qiskit:** 500 seeded random circuits on 1–10 qubits for both baseline and optimized engines, tolerance `1e-10`; all four presets are also compared against Qiskit.
- **WASM parity:** `tests/wasm/parity.mjs` applies all gates, rotations, controlled gates and phase flips across engines, checks probabilities and sampling, and checks benchmark checksums for every built variant.
- **Unit tests:** gate matrices, circuit structure, preset matching, Grover circuit shape, share encoding/validation, probability and formatting helpers.
- **Playwright:** search interaction/playback, preset switching, gate placement/undo/CNOT/rotation, shot measurement, share-link round trip, malformed links, race results and checksum agreement, tab routing and mobile overflow.

## Benchmark summary

From [`bench/results/latest.md`](bench/results/latest.md) (Node 26.12 on an Intel i5-1240P, median wall time):

| Configuration | Baseline | Blocked loop | SIMD, no fusion | SIMD + fusion | Fusion speedup |
| --- | ---: | ---: | ---: | ---: | ---: |
| 12 qubits, 32 layers × 4, 9 runs | 2.70 ms | 2.29 ms | 2.61 ms | 1.18 ms | 2.29× |
| 14 qubits, 48 layers × 4, 9 runs | 15.78 ms | 13.43 ms | 15.87 ms | 7.26 ms | 2.17× |
| 16 qubits, 32 layers × 2, 7 runs | 23.05 ms | 19.72 ms | 22.22 ms | 10.32 ms | 2.23× |

All checksums agree across variants. Fusion is the dominant win on these mixed workloads; blocked loops add a smaller gain and SIMD alone is roughly neutral at larger sizes because of load/store and stride overhead. See [`docs/BENCHMARKS.md`](docs/BENCHMARKS.md) for full tables and methodology.

## CI and deployment

- `.github/workflows/ci.yml` runs C tests, Qiskit comparisons, WASM parity, benchmark smoke test, TypeScript checks, Vitest and Playwright.
- `.github/workflows/deploy.yml` builds the static bundle and deploys it to GitHub Pages from `main`.
- The built WASM files are committed under `web/public/wasm/` so the Pages build needs only Node; rebuild them with `make wasm` after changing C sources.

## Project layout

```text
engine/              C API, baseline and optimized implementations, C tests
bench/               shared benchmark kernel, runner script and recorded results
tests/reference/     Qiskit random-circuit and preset comparison
tests/unit/          Vitest unit tests
tests/e2e/           Playwright browser tests
tests/wasm/          Node-based WASM parity and checksum checks
wasm/                Emscripten build script
web/                 Vite entry HTML, TypeScript source, styles and public WASM
scripts/             offline bundle and screenshot generation
docs/                design notes, benchmark write-up and screenshots
```
