import { pathToFileURL } from "node:url";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const wasmDir = path.join(root, "web/public/wasm");
const benchDir = path.join(root, "build/bench");

const GATE_MATRICES = {
  h: [Math.SQRT1_2, 0, Math.SQRT1_2, 0, Math.SQRT1_2, 0, -Math.SQRT1_2, 0],
  x: [0, 0, 1, 0, 1, 0, 0, 0],
  y: [0, 0, 0, -1, 0, 1, 0, 0],
  z: [1, 0, 0, 0, 0, 0, -1, 0],
  s: [1, 0, 0, 0, 0, 0, 0, 1],
  t: [1, 0, 0, 0, 0, 0, Math.SQRT1_2, Math.SQRT1_2],
};

function matrix(gate, theta = 0) {
  if (gate === "rx") {
    const c = Math.cos(theta / 2);
    const s = Math.sin(theta / 2);
    return [c, 0, 0, -s, 0, -s, c, 0];
  }
  if (gate === "ry") {
    const c = Math.cos(theta / 2);
    const s = Math.sin(theta / 2);
    return [c, 0, -s, 0, s, 0, c, 0];
  }
  if (gate === "rz") {
    const c = Math.cos(theta / 2);
    const s = Math.sin(theta / 2);
    return [c, -s, 0, 0, 0, 0, c, s];
  }
  return GATE_MATRICES[gate];
}

async function loadFactory(dir, file) {
  const mod = await import(pathToFileURL(path.join(dir, file)).href);
  return mod.default;
}

async function runCircuit(factory) {
  const mod = await factory();
  const n = 5;
  const dim = 1 << n;
  const state = mod._qsim_create(n);
  const ptr = mod._malloc(64);
  if (state === 0 || ptr === 0) {
    throw new Error("allocation failed");
  }
  const names = ["h", "x", "y", "z", "s", "t", "rx", "ry", "rz"];
  let applied = 0;
  try {
    for (let i = 0; i < 72; i++) {
      const target = i % n;
      const control = (target + 1 + (i % (n - 1))) % n;
      const gate = names[i % names.length];
      const theta = -5.5 + i * 0.173;
      const m = matrix(gate, theta);
      mod.HEAPF64.set(m, ptr >> 3);
      const status = mod._qsim_apply_1q(state, target, ptr);
      if (status !== 0) throw new Error(`1q failed at ${i}: ${status}`);
      applied++;
      if (i % 3 === 0) {
        const cz = i % 2 === 0;
        mod.HEAPF64.set(matrix(cz ? "z" : "x"), ptr >> 3);
        const controlled = mod._qsim_apply_controlled(state, control, target, ptr);
        if (controlled !== 0) throw new Error(`controlled failed at ${i}: ${controlled}`);
        applied++;
      }
      if (i % 7 === 0) {
        const index = (i * 37 + 11) % dim;
        const flip = mod._qsim_phase_flip(state, index);
        if (flip !== 0) throw new Error(`phase flip failed at ${i}: ${flip}`);
        applied++;
      }
    }
    // Leave a pending single-qubit gate so observation must flush fusion state.
    const tail = matrix("ry", 0.913);
    mod.HEAPF64.set(tail, ptr >> 3);
    if (mod._qsim_apply_1q(state, 2, ptr) !== 0) throw new Error("tail gate failed");
    applied++;
    const statePtr = mod._qsim_state(state);
    if (statePtr === 0) throw new Error("null state pointer");
    const amps = Array.from(mod.HEAPF64.slice(statePtr >> 3, (statePtr >> 3) + 2 * dim));
    const probs = new Float64Array(dim);
    const probsPtr = mod._malloc(dim * 8);
    mod._qsim_probabilities(state, probsPtr);
    const outProbs = Array.from(mod.HEAPF64.slice(probsPtr >> 3, (probsPtr >> 3) + dim));
    mod._free(probsPtr);
    const sampled = mod._qsim_sample(state, 0.734);
    return { amps, outProbs, sampled, applied };
  } finally {
    mod._free(ptr);
    mod._qsim_destroy(state);
  }
}

function maxDiff(a, b) {
  if (a.length !== b.length) return Number.POSITIVE_INFINITY;
  let max = 0;
  for (let i = 0; i < a.length; i++) {
    max = Math.max(max, Math.abs(a[i] - b[i]));
  }
  return max;
}

async function loadOptional(dir, file) {
  try {
    return await loadFactory(dir, file);
  } catch {
    return null;
  }
}

const failures = [];
const baselineFactory = await loadFactory(wasmDir, "qsim-baseline.js");
const scalarFactory = await loadFactory(wasmDir, "qsim-optimized-scalar.js");
const simdFactory = await loadFactory(wasmDir, "qsim-optimized-simd.js");

const baseline = await runCircuit(baselineFactory);
console.log(`Reference circuit: ${baseline.applied} operations, sampled |${baseline.sampled.toString(2).padStart(5, "0")}⟩`);
for (const [name, factory] of [
  ["optimized scalar", scalarFactory],
  ["optimized SIMD", simdFactory],
]) {
  const result = await runCircuit(factory);
  const ampDiff = maxDiff(baseline.amps, result.amps);
  const probDiff = maxDiff(baseline.outProbs, result.outProbs);
  const sameSample = baseline.sampled === result.sampled;
  const passed = ampDiff < 1e-11 && probDiff < 1e-11 && sameSample;
  console.log(
    `${name}: amplitude diff ${ampDiff.toExponential(2)}, probability diff ${probDiff.toExponential(2)}, sample ${sameSample ? "match" : "MISMATCH"} — ${passed ? "PASS" : "FAIL"}`,
  );
  if (!passed) failures.push(name);
}

const benchConfigs = [
  { n: 10, depth: 32, reps: 8, seed: 7 },
  { n: 12, depth: 16, reps: 4, seed: 99 },
];
const productionFactories = {
  baseline: baselineFactory,
  "optimized-scalar": scalarFactory,
  "optimized-simd": simdFactory,
};
for (const config of benchConfigs) {
  const checks = {};
  for (const [name, factory] of Object.entries(productionFactories)) {
    const mod = await factory();
    checks[name] = mod._qsim_bench_run(config.n, config.depth, config.reps, config.seed);
  }
  const ref = checks.baseline;
  for (const [name, value] of Object.entries(checks)) {
    const diff = Math.abs(value - ref);
    const tolerance = 1e-9 * Math.max(1, Math.abs(ref));
    const passed = Number.isFinite(value) && diff <= tolerance;
    console.log(
      `bench n=${config.n} depth=${config.depth} reps=${config.reps}: ${name} checksum ${value.toFixed(6)} (diff ${diff.toExponential(2)}) — ${passed ? "PASS" : "FAIL"}`,
    );
    if (!passed) failures.push(`bench ${name}`);
  }
}

const variantFiles = [
  ["bench-baseline", "bench-baseline.js"],
  ["loop", "bench-loop.js"],
  ["simd", "bench-simd.js"],
  ["fusion", "bench-fusion.js"],
];
for (const [label, file] of variantFiles) {
  const factory = await loadOptional(benchDir, file);
  if (!factory) {
    console.log(`benchmark variant ${label}: skipped (not built)`);
    continue;
  }
  const mod = await factory();
  const value = mod._qsim_bench_run(12, 32, 4, 20261223);
  const passed = Number.isFinite(value) && value > 0;
  console.log(`benchmark variant ${label}: checksum ${value.toFixed(6)} — ${passed ? "PASS" : "FAIL"}`);
  if (!passed) failures.push(`variant ${label}`);
}

if (failures.length > 0) {
  console.error(`WASM checks failed: ${failures.join(", ")}`);
  process.exit(1);
}
console.log("WASM parity checks passed");
