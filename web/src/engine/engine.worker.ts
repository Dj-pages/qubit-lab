import {
  gateMatrix,
  isOneQGate,
  type OneQGate,
} from "../lib/gates";
import { median } from "../lib/probabilities";
import {
  MAX_ENGINE_QUBITS,
  type EngineOp,
} from "../lib/circuit";
import type {
  EnginePreference,
  InitMessage,
  MeasureRequest,
  MeasureResult,
  RaceRequest,
  RaceResult,
  SimulateRequest,
  SimulateResult,
  WorkerRequest,
  WorkerResponse,
} from "./protocol";

interface QsimModule {
  HEAPF64: Float64Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
  _qsim_create(n: number): number;
  _qsim_destroy(state: number): void;
  _qsim_reset(state: number): void;
  _qsim_apply_1q(state: number, target: number, matrix: number): number;
  _qsim_apply_controlled(
    state: number,
    control: number,
    target: number,
    matrix: number,
  ): number;
  _qsim_phase_flip(state: number, basisIndex: number): number;
  _qsim_probabilities(state: number, out: number): void;
  _qsim_sample(state: number, random01: number): number;
  _qsim_state(state: number): number;
  _qsim_bench_run(
    n: number,
    depth: number,
    reps: number,
    seed: number,
  ): number;
}

type EmscriptenFactory = (options?: {
  locateFile?: (path: string, prefix: string) => string;
}) => Promise<QsimModule>;

interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
}

const ctx = self as unknown as WorkerScope;
const moduleCache = new Map<string, Promise<QsimModule>>();
const resolvedEngines = new Map<EnginePreference, Promise<ResolvedEngine>>();
let wasmBase = "";
let queue: Promise<void> = Promise.resolve();

interface ResolvedEngine {
  mod: QsimModule;
  variant: string;
}

function getWasmBase(): string {
  if (!wasmBase) {
    throw new Error("worker was not initialised with a WASM base URL");
  }
  return wasmBase;
}

async function loadModuleFile(file: string): Promise<QsimModule> {
  const base = getWasmBase();
  const url = new URL(file, base).href;
  const cached = moduleCache.get(url);
  if (cached) {
    return cached;
  }
  const promise = (async () => {
    const imported = (await import(/* @vite-ignore */ url)) as {
      default?: EmscriptenFactory;
    };
    if (typeof imported.default !== "function") {
      throw new Error(`${file} did not export an Emscripten module factory`);
    }
    return imported.default({
      locateFile: (path: string) => new URL(path, base).href,
    });
  })();
  moduleCache.set(url, promise);
  promise.catch(() => moduleCache.delete(url));
  return promise;
}

async function loadOptimizedStrict(): Promise<ResolvedEngine> {
  const candidates: Array<[string, string]> = [
    ["qsim-optimized-simd.js", "optimized (SIMD)"],
    ["qsim-optimized-scalar.js", "optimized (scalar)"],
  ];
  let lastError: unknown = null;
  for (const [file, variant] of candidates) {
    try {
      const mod = await loadModuleFile(file);
      return { mod, variant };
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(
    `optimized engine could not be loaded: ${
      lastError instanceof Error ? lastError.message : String(lastError)
    }`,
  );
}

async function resolveEngine(
  preference: EnginePreference,
): Promise<ResolvedEngine> {
  const cached = resolvedEngines.get(preference);
  if (cached) {
    return cached;
  }
  const promise = (async () => {
    if (preference === "baseline") {
      return {
        mod: await loadModuleFile("qsim-baseline.js"),
        variant: "baseline",
      };
    }
    try {
      return await loadOptimizedStrict();
    } catch {
      return {
        mod: await loadModuleFile("qsim-baseline.js"),
        variant: "baseline (optimized unavailable)",
      };
    }
  })();
  resolvedEngines.set(preference, promise);
  promise.catch(() => resolvedEngines.delete(preference));
  return promise;
}

function validateQubitCount(nQubits: number): number {
  if (
    !Number.isInteger(nQubits) ||
    nQubits < 1 ||
    nQubits > MAX_ENGINE_QUBITS
  ) {
    throw new Error(`invalid qubit count: ${nQubits}`);
  }
  return 1 << nQubits;
}

function assertIndex(value: number, limit: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value >= limit) {
    throw new Error(`invalid ${label}: ${value}`);
  }
}

function applyEngineOp(
  mod: QsimModule,
  state: number,
  dim: number,
  nQubits: number,
  matrixPtr: number,
  op: EngineOp,
  opIndex: number,
): void {
  const fail = (status: number) => {
    throw new Error(
      `engine returned error ${status} at operation ${opIndex} (${op.type})`,
    );
  };

  if (op.type === "phase") {
    assertIndex(op.index, dim, "phase-flip index");
    const status = mod._qsim_phase_flip(state, op.index);
    if (status !== 0) {
      fail(status);
    }
    return;
  }

  let matrix: Float64Array;
  let status: number;
  if (op.type === "1q") {
    if (!isOneQGate(op.gate)) {
      throw new Error(`unknown gate at operation ${opIndex}`);
    }
    assertIndex(op.target, nQubits, "target");
    matrix = gateMatrix(op.gate as OneQGate, op.theta ?? 0);
    mod.HEAPF64.set(matrix, matrixPtr >> 3);
    status = mod._qsim_apply_1q(state, op.target, matrixPtr);
  } else {
    if (op.gate !== "x" && op.gate !== "z") {
      throw new Error(`unknown controlled gate at operation ${opIndex}`);
    }
    assertIndex(op.control, nQubits, "control");
    assertIndex(op.target, nQubits, "target");
    if (op.control === op.target) {
      throw new Error(`control equals target at operation ${opIndex}`);
    }
    matrix = gateMatrix(op.gate, 0);
    mod.HEAPF64.set(matrix, matrixPtr >> 3);
    status = mod._qsim_apply_controlled(
      state,
      op.control,
      op.target,
      matrixPtr,
    );
  }
  if (status !== 0) {
    fail(status);
  }
}

function applyOps(
  mod: QsimModule,
  state: number,
  dim: number,
  nQubits: number,
  matrixPtr: number,
  ops: EngineOp[],
  afterOp?: (opIndex: number) => void,
): void {
  for (let i = 0; i < ops.length; i++) {
    applyEngineOp(mod, state, dim, nQubits, matrixPtr, ops[i], i);
    afterOp?.(i);
  }
}

function simulateWithModule(
  mod: QsimModule,
  nQubits: number,
  ops: EngineOp[],
  captureAt: number[],
): { amplitudes: Float64Array; snapshots: Float64Array[] } {
  const dim = validateQubitCount(nQubits);
  if (!Array.isArray(ops)) {
    throw new Error("operations must be an array");
  }
  if (!Array.isArray(captureAt)) {
    throw new Error("capture positions must be an array");
  }
  for (const position of captureAt) {
    assertIndex(position, ops.length, "capture position");
  }

  const state = mod._qsim_create(nQubits);
  if (state === 0) {
    throw new Error(`could not allocate a ${nQubits}-qubit state`);
  }

  let matrixPtr = 0;
  let probsPtr = 0;
  try {
    matrixPtr = mod._malloc(64);
    if (matrixPtr === 0) {
      throw new Error("could not allocate the gate matrix buffer");
    }

    const snapshots = new Array<Float64Array>(captureAt.length);
    if (captureAt.length > 0) {
      probsPtr = mod._malloc(dim * 8);
      if (probsPtr === 0) {
        throw new Error("could not allocate the probability buffer");
      }
    }

    const captureMap = new Map<number, number[]>();
    captureAt.forEach((position, snapshotIndex) => {
      const slots = captureMap.get(position) ?? [];
      slots.push(snapshotIndex);
      captureMap.set(position, slots);
    });

    applyOps(mod, state, dim, nQubits, matrixPtr, ops, (opIndex) => {
      const slots = captureMap.get(opIndex);
      if (!slots) {
        return;
      }
      mod._qsim_probabilities(state, probsPtr);
      const start = probsPtr >> 3;
      for (const slot of slots) {
        snapshots[slot] = mod.HEAPF64.slice(start, start + dim);
      }
    });

    const statePtr = mod._qsim_state(state);
    if (statePtr === 0) {
      throw new Error("engine returned a null state pointer");
    }
    const start = statePtr >> 3;
    const amplitudes = mod.HEAPF64.slice(start, start + 2 * dim);
    return { amplitudes, snapshots };
  } finally {
    if (probsPtr !== 0) {
      mod._free(probsPtr);
    }
    if (matrixPtr !== 0) {
      mod._free(matrixPtr);
    }
    mod._qsim_destroy(state);
  }
}

function measureWithModule(
  mod: QsimModule,
  nQubits: number,
  ops: EngineOp[],
  shots: number,
): Uint32Array {
  const dim = validateQubitCount(nQubits);
  if (!Number.isInteger(shots) || shots < 1 || shots > 65536) {
    throw new Error(`invalid shot count: ${shots}`);
  }

  const state = mod._qsim_create(nQubits);
  if (state === 0) {
    throw new Error(`could not allocate a ${nQubits}-qubit state`);
  }

  let matrixPtr = 0;
  try {
    matrixPtr = mod._malloc(64);
    if (matrixPtr === 0) {
      throw new Error("could not allocate the gate matrix buffer");
    }
    applyOps(mod, state, dim, nQubits, matrixPtr, ops);

    const randomWords = new Uint32Array(shots);
    crypto.getRandomValues(randomWords);
    const counts = new Uint32Array(dim);
    for (let i = 0; i < shots; i++) {
      const random01 = randomWords[i] / 4294967296;
      const outcome = mod._qsim_sample(state, random01);
      if (outcome < 0 || outcome >= dim) {
        throw new Error(`engine returned an out-of-range sample: ${outcome}`);
      }
      counts[outcome] += 1;
    }
    return counts;
  } finally {
    if (matrixPtr !== 0) {
      mod._free(matrixPtr);
    }
    mod._qsim_destroy(state);
  }
}

const MIN_TIMED_RUN_MS = 50;
const CALIBRATION_TARGET_MS = 60;
const MAX_REPEAT_COUNT = 1_000_000;
const MAX_RACE_ATTEMPTS = 12;

function runBenchOnce(
  mod: QsimModule,
  config: RaceRequest,
  repeatCount: number,
): number {
  if (
    !Number.isInteger(repeatCount) ||
    repeatCount < 1 ||
    repeatCount > MAX_REPEAT_COUNT
  ) {
    throw new Error(`invalid circuit repeat count: ${repeatCount}`);
  }
  const checksum = mod._qsim_bench_run(
    config.nQubits,
    config.depth,
    config.reps * repeatCount,
    config.seed,
  );
  if (!Number.isFinite(checksum) || checksum < 0) {
    throw new Error("benchmark kernel returned an error");
  }
  return checksum;
}

function scaleRepeatCount(repeatCount: number, shortestMs: number): number {
  const scaled = Math.ceil(
    (repeatCount * CALIBRATION_TARGET_MS) / Math.max(shortestMs, 0.001),
  );
  const next = Math.max(repeatCount + 1, scaled);
  if (next > MAX_REPEAT_COUNT) {
    throw new Error(
      `could not calibrate a timed run of at least ${MIN_TIMED_RUN_MS} ms`,
    );
  }
  return next;
}

function calibrateRepeatCount(
  baseline: QsimModule,
  optimized: QsimModule,
  config: RaceRequest,
): number {
  let repeatCount = 1;
  for (let attempt = 0; attempt < MAX_RACE_ATTEMPTS; attempt++) {
    const baseStart = performance.now();
    runBenchOnce(baseline, config, repeatCount);
    const baseMs = performance.now() - baseStart;
    const optStart = performance.now();
    runBenchOnce(optimized, config, repeatCount);
    const optMs = performance.now() - optStart;
    const shortestMs = Math.min(baseMs, optMs);
    if (shortestMs >= CALIBRATION_TARGET_MS) {
      return repeatCount;
    }
    repeatCount = scaleRepeatCount(repeatCount, shortestMs);
  }
  throw new Error(
    `could not calibrate a timed run of at least ${MIN_TIMED_RUN_MS} ms`,
  );
}

interface TimedRace {
  baselineRuns: number[];
  optimizedRuns: number[];
  baselineChecksum: number;
  optimizedChecksum: number;
}

function collectTimedRuns(
  baseline: QsimModule,
  optimized: QsimModule,
  config: RaceRequest,
  repeatCount: number,
): TimedRace {
  const baselineRuns: number[] = [];
  const optimizedRuns: number[] = [];
  let baselineChecksum = 0;
  let optimizedChecksum = 0;

  for (let i = 0; i < config.runs; i++) {
    const baseFirst = i % 2 === 0;
    if (baseFirst) {
      const start = performance.now();
      baselineChecksum = runBenchOnce(baseline, config, repeatCount);
      baselineRuns.push(performance.now() - start);
      const start2 = performance.now();
      optimizedChecksum = runBenchOnce(optimized, config, repeatCount);
      optimizedRuns.push(performance.now() - start2);
    } else {
      const start2 = performance.now();
      optimizedChecksum = runBenchOnce(optimized, config, repeatCount);
      optimizedRuns.push(performance.now() - start2);
      const start = performance.now();
      baselineChecksum = runBenchOnce(baseline, config, repeatCount);
      baselineRuns.push(performance.now() - start);
    }
  }

  return { baselineRuns, optimizedRuns, baselineChecksum, optimizedChecksum };
}

async function runRace(request: RaceRequest): Promise<RaceResult> {
  if (
    !Number.isInteger(request.nQubits) ||
    request.nQubits < 1 ||
    request.nQubits > MAX_ENGINE_QUBITS ||
    !Number.isInteger(request.depth) ||
    request.depth < 1 ||
    !Number.isInteger(request.reps) ||
    request.reps < 1 ||
    !Number.isInteger(request.runs) ||
    request.runs < 5 ||
    request.runs > 25 ||
    !Number.isInteger(request.seed) ||
    request.seed < 0 ||
    request.seed > 0xffffffff
  ) {
    throw new Error("invalid race parameters");
  }

  const baseline = await loadModuleFile("qsim-baseline.js");
  const optimized = await loadOptimizedStrict();

  runBenchOnce(baseline, request, 1);
  runBenchOnce(optimized.mod, request, 1);

  let repeatCount = calibrateRepeatCount(baseline, optimized.mod, request);
  let timed: TimedRace | null = null;
  for (let attempt = 0; attempt < MAX_RACE_ATTEMPTS; attempt++) {
    const candidate = collectTimedRuns(
      baseline,
      optimized.mod,
      request,
      repeatCount,
    );
    const shortestMs = Math.min(
      ...candidate.baselineRuns,
      ...candidate.optimizedRuns,
    );
    if (shortestMs >= MIN_TIMED_RUN_MS) {
      timed = candidate;
      break;
    }
    repeatCount = scaleRepeatCount(repeatCount, shortestMs);
  }
  if (timed === null) {
    throw new Error(
      `could not complete timed runs of at least ${MIN_TIMED_RUN_MS} ms`,
    );
  }

  return {
    optimizedEngine: optimized.variant,
    baseline: {
      runs: timed.baselineRuns,
      median: median(timed.baselineRuns),
      checksum: timed.baselineChecksum,
    },
    optimized: {
      runs: timed.optimizedRuns,
      median: median(timed.optimizedRuns),
      checksum: timed.optimizedChecksum,
    },
    config: {
      nQubits: request.nQubits,
      depth: request.depth,
      reps: request.reps,
      repeatCount,
      seed: request.seed,
      runs: request.runs,
    },
  };
}

function transferListFor(result: unknown): Transferable[] {
  if (typeof result !== "object" || result === null) {
    return [];
  }
  const buffers: Transferable[] = [];
  const maybe = result as {
    amplitudes?: Float64Array;
    snapshots?: Float64Array[];
    counts?: Uint32Array;
  };
  if (maybe.amplitudes) {
    buffers.push(maybe.amplitudes.buffer as ArrayBuffer);
  }
  if (maybe.snapshots) {
    for (const snapshot of maybe.snapshots) {
      buffers.push(snapshot.buffer as ArrayBuffer);
    }
  }
  if (maybe.counts) {
    buffers.push(maybe.counts.buffer as ArrayBuffer);
  }
  return buffers;
}

async function handleRequest(request: Exclude<WorkerRequest, InitMessage>): Promise<void> {
  try {
    let result: unknown;
    if (request.type === "simulate") {
      const simulate = request as SimulateRequest;
      const resolved = await resolveEngine(simulate.engine ?? "optimized");
      const output = simulateWithModule(
        resolved.mod,
        simulate.nQubits,
        simulate.ops,
        simulate.captureAt ?? [],
      );
      const response: SimulateResult = {
        engineUsed: resolved.variant,
        amplitudes: output.amplitudes,
        snapshots: output.snapshots,
      };
      result = response;
    } else if (request.type === "measure") {
      const measure = request as MeasureRequest;
      const resolved = await resolveEngine(measure.engine ?? "optimized");
      const counts = measureWithModule(
        resolved.mod,
        measure.nQubits,
        measure.ops,
        measure.shots,
      );
      const response: MeasureResult = {
        engineUsed: resolved.variant,
        counts,
        total: measure.shots,
        shots: measure.shots,
      };
      result = response;
    } else {
      result = await runRace(request as RaceRequest);
    }

    const response: WorkerResponse = { id: request.id, ok: true, result };
    ctx.postMessage(response, transferListFor(result));
  } catch (error) {
    const response: WorkerResponse = {
      id: request.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
    ctx.postMessage(response);
  }
}

ctx.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const data = event.data;
  if (data.type === "init") {
    wasmBase = data.wasmBase.endsWith("/") ? data.wasmBase : `${data.wasmBase}/`;
    return;
  }
  queue = queue.then(() => handleRequest(data));
};
