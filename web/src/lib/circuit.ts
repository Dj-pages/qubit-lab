import presetManifest from "../presets.json";
import {
  DEFAULT_THETA,
  isOneQGate,
  isRotationGate,
  type OneQGate,
} from "./gates";

export const MAX_QUBITS = 8;
export const MIN_QUBITS = 1;
export const MIN_COLS = 8;
export const MAX_COLS = 32;
export const MAX_OPS = 256;
export const MAX_ENGINE_QUBITS = 20;
export const GROVER_QUBITS = 12;
export const GROVER_BOXES = 1 << GROVER_QUBITS;
export const GROVER_ROUNDS = 50;

export interface Op1Q {
  type: "1q";
  gate: OneQGate;
  target: number;
  theta?: number;
  col?: number;
}

export interface OpControlled {
  type: "controlled";
  gate: "x" | "z";
  control: number;
  target: number;
  col?: number;
}

export interface OpPhase {
  type: "phase";
  index: number;
  col?: number;
}

export type EngineOp = Op1Q | OpControlled | OpPhase;
export type CircuitOp = (Op1Q | OpControlled) & { col: number };

export interface CircuitState {
  nQubits: number;
  cols: number;
  ops: CircuitOp[];
}

export interface Preset {
  id: string;
  name: string;
  summary: string;
  nQubits: number;
  cols: number;
  ops: CircuitOp[];
}

interface RawPreset {
  id: string;
  name: string;
  summary: string;
  nQubits: number;
  cols: number;
  ops: Array<Record<string, unknown>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function rawOpToCircuitOp(raw: Record<string, unknown>): CircuitOp {
  if (!isNonNegativeInteger(raw.col)) {
    throw new Error("preset operation is missing a column");
  }
  if (raw.type === "1q") {
    if (!isOneQGate(raw.gate) || !isNonNegativeInteger(raw.target)) {
      throw new Error("invalid single-qubit preset operation");
    }
    const op: CircuitOp = {
      type: "1q",
      gate: raw.gate,
      target: raw.target,
      col: raw.col,
    };
    if (isRotationGate(raw.gate)) {
      op.theta = typeof raw.theta === "number" ? raw.theta : DEFAULT_THETA;
    }
    return op;
  }
  if (raw.type === "controlled") {
    if (
      (raw.gate !== "x" && raw.gate !== "z") ||
      !isNonNegativeInteger(raw.control) ||
      !isNonNegativeInteger(raw.target)
    ) {
      throw new Error("invalid controlled preset operation");
    }
    return {
      type: "controlled",
      gate: raw.gate,
      control: raw.control,
      target: raw.target,
      col: raw.col,
    };
  }
  throw new Error("unknown preset operation type");
}

function loadPresets(): Preset[] {
  const rawPresets = (presetManifest as { presets?: unknown }).presets;
  if (!Array.isArray(rawPresets)) {
    throw new Error("preset manifest is malformed");
  }
  return rawPresets.map((value) => {
    if (!isRecord(value) || !Array.isArray(value.ops)) {
      throw new Error("preset entry is malformed");
    }
    const preset: Preset = {
      id: String(value.id),
      name: String(value.name),
      summary: String(value.summary),
      nQubits: Number(value.nQubits),
      cols: Number(value.cols),
      ops: (value.ops as RawPreset["ops"]).map(rawOpToCircuitOp),
    };
    return preset;
  });
}

export const PRESETS: readonly Preset[] = loadPresets();

export function getPreset(id: string): Preset {
  const preset = PRESETS.find((item) => item.id === id);
  if (!preset) {
    throw new Error(`unknown preset: ${id}`);
  }
  return preset;
}

export function circuitFromPreset(preset: Preset): CircuitState {
  return {
    nQubits: preset.nQubits,
    cols: Math.max(MIN_COLS, preset.cols),
    ops: preset.ops.map((op) => ({ ...op }) as CircuitOp),
  };
}

export function cloneCircuit(circuit: CircuitState): CircuitState {
  return {
    nQubits: circuit.nQubits,
    cols: circuit.cols,
    ops: circuit.ops.map((op) => ({ ...op }) as CircuitOp),
  };
}

export function sortOpsByColumn<T extends EngineOp>(ops: readonly T[]): T[] {
  return ops
    .map((op, index) => ({ op, index }))
    .sort((a, b) => (a.op.col ?? 0) - (b.op.col ?? 0) || a.index - b.index)
    .map((entry) => entry.op);
}

export function opRowRange(op: Op1Q | OpControlled): [number, number] {
  if (op.type === "1q") {
    return [op.target, op.target];
  }
  return [Math.min(op.control, op.target), Math.max(op.control, op.target)];
}

export function opOccupiesCell(op: CircuitOp, row: number, col: number): boolean {
  if (op.col !== col) {
    return false;
  }
  const [low, high] = opRowRange(op);
  return row >= low && row <= high;
}

export function findOpAt(
  circuit: CircuitState,
  row: number,
  col: number,
): CircuitOp | undefined {
  return circuit.ops.find((op) => opOccupiesCell(op, row, col));
}

export function opsOverlap(a: CircuitOp, b: CircuitOp): boolean {
  if (a.col !== b.col) {
    return false;
  }
  const [aLow, aHigh] = opRowRange(a);
  const [bLow, bHigh] = opRowRange(b);
  return aLow <= bHigh && bLow <= aHigh;
}

export function hasOverlappingOps(ops: readonly CircuitOp[]): boolean {
  for (let i = 0; i < ops.length; i++) {
    for (let j = i + 1; j < ops.length; j++) {
      if (opsOverlap(ops[i], ops[j])) {
        return true;
      }
    }
  }
  return false;
}

export function opsEqual(a: CircuitOp, b: CircuitOp): boolean {
  if (a.type !== b.type || a.col !== b.col) {
    return false;
  }
  if (a.type === "1q" && b.type === "1q") {
    if (a.gate !== b.gate || a.target !== b.target) {
      return false;
    }
    if (isRotationGate(a.gate)) {
      return Math.abs((a.theta ?? 0) - (b.theta ?? 0)) < 1e-12;
    }
    return true;
  }
  if (a.type === "controlled" && b.type === "controlled") {
    return (
      a.gate === b.gate && a.control === b.control && a.target === b.target
    );
  }
  return false;
}

function canonicalOps(ops: readonly CircuitOp[]): CircuitOp[] {
  return [...ops].sort((x, y) => {
    if (x.col !== y.col) return x.col - y.col;
    const [xLow, xHigh] = opRowRange(x);
    const [yLow, yHigh] = opRowRange(y);
    if (xLow !== yLow) return xLow - yLow;
    if (xHigh !== yHigh) return xHigh - yHigh;
    if (x.type !== y.type) return x.type.localeCompare(y.type);
    if (x.type === "1q" && y.type === "1q") {
      if (x.gate !== y.gate) return x.gate.localeCompare(y.gate);
      if (x.target !== y.target) return x.target - y.target;
      return (x.theta ?? 0) - (y.theta ?? 0);
    }
    if (x.type === "controlled" && y.type === "controlled") {
      if (x.gate !== y.gate) return x.gate.localeCompare(y.gate);
      if (x.control !== y.control) return x.control - y.control;
      return x.target - y.target;
    }
    return 0;
  });
}

export function circuitsEquivalent(a: CircuitState, b: CircuitState): boolean {
  if (a.nQubits !== b.nQubits || a.ops.length !== b.ops.length) {
    return false;
  }
  const aOps = canonicalOps(a.ops);
  const bOps = canonicalOps(b.ops);
  return aOps.every((op, index) => opsEqual(op, bOps[index]));
}

export function matchingPreset(circuit: CircuitState): Preset | undefined {
  return PRESETS.find((preset) =>
    circuitsEquivalent(circuit, circuitFromPreset(preset)),
  );
}

/** Operations for the simulated Grover search with an explicit marked oracle. */
export function buildGroverCircuit(
  nQubits: number,
  markedIndex: number,
  rounds: number,
): { ops: EngineOp[]; captureAt: number[] } {
  if (
    !Number.isInteger(nQubits) ||
    nQubits < 1 ||
    nQubits > MAX_ENGINE_QUBITS ||
    !Number.isInteger(markedIndex) ||
    markedIndex < 0 ||
    markedIndex >= 1 << nQubits ||
    !Number.isInteger(rounds) ||
    rounds < 0
  ) {
    throw new Error("invalid Grover search parameters");
  }

  const ops: EngineOp[] = [];
  const captureAt: number[] = [];

  for (let q = 0; q < nQubits; q++) {
    ops.push({ type: "1q", gate: "h", target: q });
  }
  captureAt.push(ops.length - 1);

  for (let round = 0; round < rounds; round++) {
    // Simulated oracle: the program knows markedIndex and only uses it here,
    // as a phase flip. A physical oracle would not expose the answer.
    ops.push({ type: "phase", index: markedIndex });

    // Diffusion about the uniform state: H^n, phase flip on |0...0>, H^n.
    // The phase flip differs from the usual reflection by a global sign.
    for (let q = 0; q < nQubits; q++) {
      ops.push({ type: "1q", gate: "h", target: q });
    }
    ops.push({ type: "phase", index: 0 });
    for (let q = 0; q < nQubits; q++) {
      ops.push({ type: "1q", gate: "h", target: q });
    }

    captureAt.push(ops.length - 1);
  }

  return { ops, captureAt };
}

export function isOneQubitOp(op: EngineOp): op is Op1Q {
  return op.type === "1q";
}

export function isControlledOp(op: EngineOp): op is OpControlled {
  return op.type === "controlled";
}

export function isPhaseOp(op: EngineOp): op is OpPhase {
  return op.type === "phase";
}
