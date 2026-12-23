export type OneQGate = "h" | "x" | "y" | "z" | "s" | "t" | "rx" | "ry" | "rz";
export type RotationGate = "rx" | "ry" | "rz";
export type ControlledGate = "x" | "z";

export const ONE_Q_GATES: readonly OneQGate[] = [
  "h",
  "x",
  "y",
  "z",
  "s",
  "t",
  "rx",
  "ry",
  "rz",
];

export const PALETTE_GATES: readonly OneQGate[] = [
  "h",
  "x",
  "y",
  "z",
  "s",
  "t",
  "rx",
  "ry",
  "rz",
];

export const GATE_LABELS: Record<string, string> = {
  h: "H",
  x: "X",
  y: "Y",
  z: "Z",
  s: "S",
  t: "T",
  rx: "Rx",
  ry: "Ry",
  rz: "Rz",
  cx: "CNOT",
  cz: "CZ",
};

export const GATE_NAMES: Record<string, string> = {
  h: "Hadamard",
  x: "Pauli X",
  y: "Pauli Y",
  z: "Pauli Z",
  s: "Phase S",
  t: "T gate",
  rx: "X rotation",
  ry: "Y rotation",
  rz: "Z rotation",
  cx: "Controlled X (CNOT)",
  cz: "Controlled Z",
};

export const DEFAULT_THETA = Math.PI / 2;

export function isOneQGate(value: unknown): value is OneQGate {
  return typeof value === "string" && (ONE_Q_GATES as readonly string[]).includes(value);
}

export function isRotationGate(gate: string): gate is RotationGate {
  return gate === "rx" || gate === "ry" || gate === "rz";
}

export function isControlledGate(value: unknown): value is "cx" | "cz" {
  return value === "cx" || value === "cz";
}

export function normalizeTheta(theta: number): number {
  if (!Number.isFinite(theta)) {
    return DEFAULT_THETA;
  }
  return Math.max(-2 * Math.PI, Math.min(2 * Math.PI, theta));
}

/** 2x2 complex matrix, row-major interleaved doubles, matching qsim.h. */
export function gateMatrix(gate: OneQGate, theta = 0): Float64Array {
  const m = new Float64Array(8);
  const invSqrt2 = Math.SQRT1_2;
  switch (gate) {
    case "h":
      m[0] = invSqrt2;
      m[2] = invSqrt2;
      m[4] = invSqrt2;
      m[6] = -invSqrt2;
      break;
    case "x":
      m[2] = 1;
      m[4] = 1;
      break;
    case "y":
      m[3] = -1;
      m[5] = 1;
      break;
    case "z":
      m[0] = 1;
      m[6] = -1;
      break;
    case "s":
      m[0] = 1;
      m[7] = 1;
      break;
    case "t":
      m[0] = 1;
      m[6] = Math.SQRT1_2;
      m[7] = Math.SQRT1_2;
      break;
    case "rx": {
      const c = Math.cos(theta / 2);
      const s = Math.sin(theta / 2);
      m[0] = c;
      m[3] = -s;
      m[5] = -s;
      m[6] = c;
      break;
    }
    case "ry": {
      const c = Math.cos(theta / 2);
      const s = Math.sin(theta / 2);
      m[0] = c;
      m[2] = -s;
      m[4] = s;
      m[6] = c;
      break;
    }
    case "rz": {
      const c = Math.cos(theta / 2);
      const s = Math.sin(theta / 2);
      m[0] = c;
      m[1] = -s;
      m[6] = c;
      m[7] = s;
      break;
    }
  }
  return m;
}

export function gateDisplayName(gate: string, theta?: number): string {
  const base = GATE_LABELS[gate] ?? gate.toUpperCase();
  if (isRotationGate(gate) && theta !== undefined) {
    return `${base}(${formatTheta(theta)})`;
  }
  return base;
}

export function formatTheta(theta: number): string {
  return theta.toFixed(2);
}

export function formatRadians(theta: number): string {
  return `${theta >= 0 ? "+" : ""}${theta.toFixed(3)} rad`;
}
