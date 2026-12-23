# Design notes

## Numerical conventions

- The state vector is `2^n` complex amplitudes stored as interleaved doubles `[re, im]`.
- Qubit 0 is the least-significant bit of the basis index. Basis label `|q2 q1 q0⟩` therefore prints index bits from most significant to least significant, with `q0` rightmost.
- Gate matrices are row-major interleaved doubles, matching the C API. Rotations use the standard half-angle definitions:
  - `Rx(θ) = [[cos(θ/2), -i sin(θ/2)], [-i sin(θ/2), cos(θ/2)]]`
  - `Ry(θ) = [[cos(θ/2), -sin(θ/2)], [sin(θ/2), cos(θ/2)]]`
  - `Rz(θ) = [[e^{-iθ/2}, 0], [0, e^{iθ/2}]]`
- Global phase is physically unobservable, but the reference tests compare amplitudes directly with Qiskit, so the same conventions are used throughout.

## Why two engines

`baseline.c` is the readable, tested oracle for behavior and API semantics. It loops over all basis indices and checks the target bit on each iteration. Once Phase 1 tests and Qiskit comparison passed, the baseline was frozen and optimization moved to `engine/src/optimized/optimized.c`.

The optimized engine keeps the same struct-level observable state. Its internal differences are:

1. **Stride-blocked updates.** For a target bit `b`, each block has `2b` amplitudes; the first half pairs with the second half. This removes the per-index bit branch and walks memory sequentially.
2. **SIMD arithmetic.** Under `-DQSIM_SIMD -msimd128`, one complex amplitude (`[re, im]`) fits exactly in a wasm `f64x2`. Complex multiplication and multiplication by a 2×2 matrix are expressed with `wasm_f64x2_*` intrinsics. The broad-phase kernels are still bandwidth-heavy, which is why SIMD alone is not always faster in the benchmark.
3. **Gate fusion.** Consecutive single-qubit gates on the same target are multiplied into one pending 2×2 matrix. If the target changes, or a controlled gate, phase flip, reset or observation occurs, the pending matrix is flushed first. The resulting pass over the state vector is mathematically identical to applying the gates sequentially. `QSIM_DISABLE_FUSION` builds the same blocked loops without the buffer so its effect can be measured separately.

Observation functions take `const qsim_t *` but must flush the pending matrix before returning data. The implementation casts away const internally for that logical mutation; the engine is single-threaded and the API makes no concurrent-access promise.

## Quantum search and the oracle

The search circuit uses 12 qubits and 50 iterations:

1. Apply `H` to all qubits, producing the uniform state.
2. For each round:
   - phase-flip the marked basis index (the oracle);
   - apply `H` to all qubits;
   - phase-flip basis index 0;
   - apply `H` to all qubits.

The central pair is the usual diffusion operator up to a global sign. Because the oracle flips the marked amplitude, each round rotates the state toward the marked box. Snapshots are captured after every round, giving 51 probability arrays including the initial uniform state.

The oracle is explicitly **simulated**: the program stores the hidden index and uses it as the phase-flip index. This is adequate for illustrating amplification, but it does not demonstrate a real oracle construction. The interface explains this in the "How this works" panel.

The UI also shows a classical sequential-search comparison for the hidden box's row-order position. That comparison is explanatory; it is not a benchmark of Grover versus a classical machine.

## Circuit-builder model

- The editor state is `{ nQubits, cols, ops }`. Each operation has a column, and gates in the same column cannot occupy overlapping wire ranges.
- When simulating, operations are flattened by column. Gates in the same column on disjoint wires commute, so their relative order within the column is irrelevant. Overlap is prevented in the editor and rejected by share-link decoding.
- Replacing a gate on an occupied cell removes any operation whose wire range overlaps that cell. A two-qubit gate occupies every wire between control and target, which mirrors the visual vertical line.
- Undo stores cloned snapshots of the whole circuit (bounded to 100 entries), which keeps all mutations consistent across preset load, qubit-count change, gate placement, angle edits and deletion.
- Qubit-count reduction filters operations that would fall out of range. The user sees the resulting circuit and can undo.

### Probability visualisation

Bar height is the basis probability. Bar colour maps phase `atan2(im, re)` from `[-π, π]` onto a cyclic HSL hue. Brightness is adjusted for the search grid (`p^0.25`) so small probabilities remain visible early in the search; the legend states that brightness is probability. Probability-zero cells are rendered dim rather than hidden, matching the visual grid.

Every probability bar is a button with an accessible label. Hover, focus or tap updates a text readout containing the ket, probability, phase in radians and degrees, and amplitude. This ensures phase information is not conveyed by colour alone.

### Sampling

The builder’s "Measure 1,000 shots" button re-runs the current circuit in the worker and calls `qsim_sample` 1,000 times with cryptographically random words converted to `[0, 1)`. Counts are displayed sorted by frequency with total 1,000. The underlying state is not modified or collapsed; this is repeated sampling of the final state.

## Share links

The hash payload is base64url-encoded JSON with a version field:

```json
{"v":1,"n":2,"c":8,"o":[["h",0,0],["cx",0,1,1]]}
```

Decoding is intentionally strict:

- base64url character set, length limits and padding checks;
- fatal UTF-8 decoding;
- version must be 1;
- qubit count 1–8 and column count 8–32 (editor limits);
- operation list length at most 256;
- gate whitelist and integer range checks;
- finite angle within ±(2π + ε);
- no overlapping operations in a column.

Invalid links on a fresh load are ignored with a visible notice and the default preset is loaded. Invalid hashes changed while the app is open show a notice and preserve the current circuit. The hash is updated only when the user creates a link.

## Worker protocol and module loading

The main thread talks to a single module worker. Requests are serialized in the worker by a promise chain, which keeps the API simple and avoids concurrent access to WASM linear memory. Each response uses the numeric request ID and transfers result buffers (`Float64Array`, `Uint32Array`) instead of copying.

WASM files live under `web/public/wasm/` and are loaded with dynamic imports at runtime. `locateFile` resolves the `.wasm` sibling relative to the module URL, so the app works under a subpath deployment such as GitHub Pages. The Vite base is relative (`./`).

Engine selection:

- `simulate` and `measure` default to `optimized`. If no optimized module loads, they use baseline and report `baseline (optimized unavailable)` to the UI.
- `race` calls the strict optimized loader and throws if neither SIMD nor scalar optimized module is available. It never reports a baseline-vs-baseline result as a race.

## Benchmark design

`bench/bench_kernel.c` is shared by every build. Each layer applies H, Rz, H on one target, then a controlled X or Z. Three same-target single-qubit gates give fusion something real to combine, while controlled gates force flushes and exercise general two-qubit updates. The workload is seeded and deterministic; the checksum is a probability-weighted sum over basis states, so a wrong fusion implementation changes the checksum.

Benchmark variants are compiled separately:

- `bench-baseline`: baseline source;
- `bench-loop`: optimized source with `-DQSIM_DISABLE_FUSION`;
- `bench-simd`: optimized source with `-DQSIM_DISABLE_FUSION -DQSIM_SIMD -msimd128`;
- `bench-fusion`: optimized source with `-DQSIM_SIMD -msimd128`.

This separates the contributions of blocking, SIMD and fusion. The browser race uses the production SIMD build against baseline and verifies checksum agreement. To keep browser timing out of the sub-millisecond noise, the race calibrates a repeat count so the faster of the two engines takes at least 50 ms per timed run, then applies that same count to both engines and increases it if any measured run falls below 50 ms. The repeat count is shown with the results.

## Test strategy

- **Engine C tests** cover API behavior, invalid arguments, all matrix gates, sampling boundaries, phase flips, reset, and memory safety under ASan/UBSan.
- **Qiskit random comparison** uses a fixed seed, 500 circuits, 1–10 qubits and every supported gate. Both baseline and optimized runners must stay within `1e-10` of Qiskit.
- **Preset comparison** feeds the exact JSON presets through Qiskit and both C runners.
- **WASM parity** exercises a 108-operation circuit including every gate, controlled gates, phase flips and a pending fused gate, then compares amplitudes, probabilities, sampling and benchmark checksums across all built modules.
- **Vitest** tests pure TypeScript without a browser: gate matrices, circuit overlap/equivalence, Grover structure, strict share encoding and probability formatting.
- **Playwright** runs the real app against the dev server with system Chromium locally (or Playwright-installed Chromium in CI). It checks interactions, worker results, URL round-trips, errors, race checksums, shared repeat count, minimum calibrated run duration, tab routing and mobile overflow.

## Accessibility and responsive behavior

- Controls are native buttons, selects and labels with visible focus styling.
- The circuit grid uses buttons with descriptive `aria-label` values for each cell, and the gate palette is a toolbar with pressed state.
- Phase is shown as text as well as colour. Status messages use `aria-live`.
- Layout collapses to one column under 1020px and 760px breakpoints; the 380px mobile check is covered by Playwright for horizontal overflow.
- Motion respects `prefers-reduced-motion`.
