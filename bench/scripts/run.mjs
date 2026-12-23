import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = path.resolve(import.meta.dirname, "../..");
const benchDir = path.join(root, "build/bench");
const resultsDir = path.join(root, "bench/results");

const VARIANTS = [
  { key: "baseline", label: "baseline", file: "bench-baseline.js", description: "branching baseline loop" },
  { key: "loop", label: "optimized-loop", file: "bench-loop.js", description: "blocked loop, no fusion, no SIMD" },
  { key: "simd", label: "optimized-simd", file: "bench-simd.js", description: "blocked loop + SIMD, no fusion" },
  { key: "fusion", label: "optimized-fusion", file: "bench-fusion.js", description: "blocked loop + SIMD + gate fusion" },
];

const CONFIGS = [
  { id: "small", n: 10, depth: 32, reps: 8, seed: 20261223, runs: 9 },
  { id: "medium", n: 12, depth: 32, reps: 4, seed: 20261223, runs: 9 },
  { id: "large", n: 14, depth: 48, reps: 4, seed: 20261223, runs: 9 },
  { id: "xl", n: 16, depth: 32, reps: 2, seed: 20261223, runs: 7 },
];

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

async function loadVariant(variant) {
  const url = pathToFileURL(path.join(benchDir, variant.file)).href;
  const factory = (await import(url)).default;
  if (typeof factory !== "function") {
    throw new Error(`${variant.file} did not export a module factory`);
  }
  return factory();
}

function timeVariant(mod, config) {
  const warmup = mod._qsim_bench_run(config.n, config.depth, config.reps, config.seed);
  if (!Number.isFinite(warmup) || warmup < 0) {
    throw new Error("benchmark warmup returned an invalid checksum");
  }
  const runs = [];
  let checksum = warmup;
  for (let i = 0; i < config.runs; i++) {
    const start = performance.now();
    checksum = mod._qsim_bench_run(config.n, config.depth, config.reps, config.seed);
    runs.push(performance.now() - start);
  }
  return {
    runs,
    medianMs: median(runs),
    minMs: Math.min(...runs),
    maxMs: Math.max(...runs),
    checksum,
  };
}

const modules = {};
for (const variant of VARIANTS) {
  modules[variant.key] = await loadVariant(variant);
}

const output = {
  generatedAt: new Date().toISOString(),
  environment: {
    node: process.version,
    platform: `${os.platform()} ${os.release()}`,
    cpu: os.cpus()[0]?.model ?? "unknown",
    arch: os.arch(),
    note: "Node.js execution of Emscripten WASM modules; browser timings are separate and depend on the device.",
  },
  configs: [],
};

for (const config of CONFIGS) {
  const timings = {};
  for (const variant of VARIANTS) {
    timings[variant.key] = timeVariant(modules[variant.key], config);
  }
  const reference = timings.baseline.checksum;
  const checksumOk = VARIANTS.every((variant) => {
    const value = timings[variant.key].checksum;
    return Number.isFinite(value) && Math.abs(value - reference) <= 1e-9 * Math.max(1, Math.abs(reference));
  });
  const speedup = {};
  for (const variant of VARIANTS) {
    speedup[variant.key] = timings.baseline.medianMs / timings[variant.key].medianMs;
  }
  output.configs.push({ config, timings, speedup, checksumOk });
}

mkdirSync(resultsDir, { recursive: true });
writeFileSync(path.join(resultsDir, "latest.json"), `${JSON.stringify(output, null, 2)}\n`);

const lines = [];
lines.push("# Benchmark results");
lines.push("");
lines.push(`Generated: ${output.generatedAt}`);
lines.push("");
lines.push(`Environment: Node ${output.environment.node}, ${output.environment.platform}, ${output.environment.arch}, ${output.environment.cpu}`);
lines.push("");
lines.push("Node.js execution of the built WebAssembly modules. Median of repeated runs; warmup excluded. Checksums must agree across variants for each configuration.");
lines.push("");
for (const entry of output.configs) {
  const { config } = entry;
  lines.push(`## ${config.id}: ${config.n} qubits, ${config.depth} layers, ${config.reps} circuits, ${config.runs} runs`);
  lines.push("");
  lines.push("| Variant | Description | Median | Min | Max | Speedup vs baseline | Checksum |");
  lines.push("| --- | --- | ---: | ---: | ---: | ---: | ---: |");
  for (const variant of VARIANTS) {
    const timing = entry.timings[variant.key];
    lines.push(
      `| ${variant.label} | ${variant.description} | ${timing.medianMs.toFixed(2)} ms | ${timing.minMs.toFixed(2)} ms | ${timing.maxMs.toFixed(2)} ms | ${entry.speedup[variant.key].toFixed(2)}× | ${timing.checksum.toFixed(6)} |`,
    );
  }
  lines.push("");
  lines.push(`Checksums agree: ${entry.checksumOk ? "yes" : "NO — results invalid"}`);
  lines.push("");
}
const markdown = lines.join("\n");
writeFileSync(path.join(resultsDir, "latest.md"), markdown);

console.log(markdown);
if (output.configs.some((entry) => !entry.checksumOk)) {
  console.error("Checksum mismatch between benchmark variants");
  process.exit(1);
}
