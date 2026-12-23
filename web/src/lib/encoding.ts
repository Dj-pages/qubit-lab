import {
  MAX_COLS,
  MAX_OPS,
  MAX_QUBITS,
  MIN_COLS,
  MIN_QUBITS,
  hasOverlappingOps,
  type CircuitOp,
  type CircuitState,
} from "./circuit";
import { isOneQGate, isRotationGate } from "./gates";

export const SHARE_VERSION = 1;
const MAX_TOKEN_LENGTH = 8192;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const MAX_ANGLE = 2 * Math.PI + 1e-9;

export class CircuitLinkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CircuitLinkError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIntegerIn(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/u, "");
}

function fromBase64Url(token: string): Uint8Array {
  if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
    throw new CircuitLinkError("link payload has an invalid length");
  }
  if (!BASE64URL_RE.test(token) || token.length % 4 === 1) {
    throw new CircuitLinkError("link payload is not valid base64url");
  }
  let base64 = token.replace(/-/g, "+").replace(/_/g, "/");
  while (base64.length % 4 !== 0) {
    base64 += "=";
  }
  let binary: string;
  try {
    binary = atob(base64);
  } catch {
    throw new CircuitLinkError("link payload is not valid base64");
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function compactOp(op: CircuitOp): unknown[] {
  if (op.type === "1q") {
    if (isRotationGate(op.gate)) {
      return [op.gate, op.target, op.col, op.theta ?? 0];
    }
    return [op.gate, op.target, op.col];
  }
  return [
    op.gate === "x" ? "cx" : "cz",
    op.control,
    op.target,
    op.col,
  ];
}

export function encodeCircuit(circuit: CircuitState): string {
  if (
    !Number.isInteger(circuit.nQubits) ||
    circuit.nQubits < MIN_QUBITS ||
    circuit.nQubits > MAX_QUBITS ||
    !Number.isInteger(circuit.cols) ||
    circuit.cols < MIN_COLS ||
    circuit.cols > MAX_COLS ||
    circuit.ops.length > MAX_OPS
  ) {
    throw new CircuitLinkError("circuit is outside the shareable limits");
  }
  const payload = {
    v: SHARE_VERSION,
    n: circuit.nQubits,
    c: circuit.cols,
    o: circuit.ops.map(compactOp),
  };
  const text = JSON.stringify(payload);
  if (text.length > MAX_TOKEN_LENGTH) {
    throw new CircuitLinkError("circuit is too large for a share link");
  }
  return toBase64Url(new TextEncoder().encode(text));
}

function parseOp(raw: unknown, nQubits: number, cols: number): CircuitOp {
  if (!Array.isArray(raw) || raw.length < 3 || raw.length > 4) {
    throw new CircuitLinkError("link contains a malformed operation");
  }
  const [name, first, second, fourth] = raw;
  if (typeof name !== "string") {
    throw new CircuitLinkError("link operation has no gate name");
  }

  if (name === "cx" || name === "cz") {
    if (
      raw.length !== 4 ||
      !isIntegerIn(first, 0, nQubits - 1) ||
      !isIntegerIn(second, 0, nQubits - 1) ||
      !isIntegerIn(fourth, 0, cols - 1) ||
      first === second
    ) {
      throw new CircuitLinkError("link contains an invalid controlled gate");
    }
    return {
      type: "controlled",
      gate: name === "cx" ? "x" : "z",
      control: first,
      target: second,
      col: fourth,
    };
  }

  if (!isOneQGate(name)) {
    throw new CircuitLinkError(`link contains an unknown gate: ${name}`);
  }
  if (
    !isIntegerIn(first, 0, nQubits - 1) ||
    !isIntegerIn(second, 0, cols - 1)
  ) {
    throw new CircuitLinkError("link contains an out-of-range qubit or column");
  }

  if (isRotationGate(name)) {
    if (
      raw.length !== 4 ||
      typeof fourth !== "number" ||
      !Number.isFinite(fourth) ||
      Math.abs(fourth) > MAX_ANGLE
    ) {
      throw new CircuitLinkError("link contains an invalid rotation angle");
    }
    return {
      type: "1q",
      gate: name,
      target: first,
      col: second,
      theta: fourth,
    };
  }

  if (raw.length !== 3) {
    throw new CircuitLinkError("link contains an invalid single-qubit gate");
  }
  return { type: "1q", gate: name, target: first, col: second };
}

export function decodeCircuit(token: string): CircuitState {
  let text: string;
  try {
    const bytes = fromBase64Url(token);
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (error) {
    if (error instanceof CircuitLinkError) {
      throw error;
    }
    throw new CircuitLinkError("link payload is not valid UTF-8");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new CircuitLinkError("link payload is not valid JSON");
  }
  if (!isRecord(parsed)) {
    throw new CircuitLinkError("link payload is not an object");
  }
  if (parsed.v !== SHARE_VERSION) {
    throw new CircuitLinkError("unsupported share-link version");
  }
  if (!isIntegerIn(parsed.n, MIN_QUBITS, MAX_QUBITS)) {
    throw new CircuitLinkError("link has an invalid qubit count");
  }
  if (!isIntegerIn(parsed.c, MIN_COLS, MAX_COLS)) {
    throw new CircuitLinkError("link has an invalid column count");
  }
  if (!Array.isArray(parsed.o) || parsed.o.length > MAX_OPS) {
    throw new CircuitLinkError("link has an invalid operation list");
  }

  const ops = parsed.o.map((raw) => parseOp(raw, parsed.n as number, parsed.c as number));
  if (hasOverlappingOps(ops)) {
    throw new CircuitLinkError("link places two gates on the same wire");
  }
  return { nQubits: parsed.n as number, cols: parsed.c as number, ops };
}

export function shareHash(circuit: CircuitState): string {
  return `#c=${encodeCircuit(circuit)}`;
}

/** Returns null when the hash has no c= field; throws for an invalid c= field. */
export function decodeShareHash(hash: string): CircuitState | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!raw) {
    return null;
  }
  const params = new URLSearchParams(raw);
  const token = params.get("c");
  if (token === null) {
    return null;
  }
  return decodeCircuit(token);
}
