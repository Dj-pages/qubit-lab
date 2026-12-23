import { describe, expect, it } from "vitest";
import {
  DEFAULT_THETA,
  ONE_Q_GATES,
  gateDisplayName,
  gateMatrix,
  isControlledGate,
  isOneQGate,
  isRotationGate,
  normalizeTheta,
} from "../../web/src/lib/gates";

function expectation(gate: string, target: number, state: number[]): number[] {
  const m = gateMatrix(gate as never, 0);
  const out = state.slice();
  const bit = 1 << target;
  for (let i = 0; i < state.length / 2; i++) {
    if ((i & bit) !== 0) continue;
    const j = i | bit;
    const ar = state[2 * i];
    const ai = state[2 * i + 1];
    const br = state[2 * j];
    const bi = state[2 * j + 1];
    out[2 * i] = m[0] * ar - m[1] * ai + m[2] * br - m[3] * bi;
    out[2 * i + 1] = m[0] * ai + m[1] * ar + m[2] * bi + m[3] * br;
    out[2 * j] = m[4] * ar - m[5] * ai + m[6] * br - m[7] * bi;
    out[2 * j + 1] = m[4] * ai + m[5] * ar + m[6] * bi + m[7] * br;
  }
  return out;
}

describe("gate matrices", () => {
  it("covers all advertised gates", () => {
    expect(ONE_Q_GATES).toEqual(["h", "x", "y", "z", "s", "t", "rx", "ry", "rz"]);
    for (const gate of ONE_Q_GATES) {
      expect(isOneQGate(gate)).toBe(true);
      expect(gateMatrix(gate, 0.7)).toHaveLength(8);
      expect([...gateMatrix(gate, 0.7)].every(Number.isFinite)).toBe(true);
    }
    expect(isOneQGate("cx")).toBe(false);
    expect(isControlledGate("cx")).toBe(true);
    expect(isControlledGate("cz")).toBe(true);
    expect(isControlledGate("x")).toBe(false);
    expect(isRotationGate("rx")).toBe(true);
    expect(isRotationGate("h")).toBe(false);
  });

  it("builds Hadamard and Pauli matrices", () => {
    const r = Math.SQRT1_2;
    expect([...gateMatrix("h")].map((v) => +v.toFixed(6))).toEqual([
      +r.toFixed(6), 0, +r.toFixed(6), 0, +r.toFixed(6), 0, +(-r).toFixed(6), 0,
    ]);
    expect([...gateMatrix("x")]).toEqual([0, 0, 1, 0, 1, 0, 0, 0]);
    expect([...gateMatrix("y")]).toEqual([0, 0, 0, -1, 0, 1, 0, 0]);
    expect([...gateMatrix("z")]).toEqual([1, 0, 0, 0, 0, 0, -1, 0]);
  });

  it("normalizes rotation angles and labels", () => {
    expect(normalizeTheta(Number.NaN)).toBe(DEFAULT_THETA);
    expect(normalizeTheta(100)).toBe(2 * Math.PI);
    expect(normalizeTheta(-100)).toBe(-2 * Math.PI);
    expect(normalizeTheta(1.2)).toBe(1.2);
    expect(gateDisplayName("rx", Math.PI)).toBe("Rx(3.14)");
    expect(gateDisplayName("h")).toBe("H");
  });

  it("matches direct state evolution for X and Y", () => {
    const zero = [1, 0, 0, 0];
    expect(expectation("x", 0, zero)).toEqual([0, 0, 1, 0]);
    const afterY = expectation("y", 0, zero);
    expect(afterY[0]).toBeCloseTo(0, 12);
    expect(afterY[1]).toBeCloseTo(0, 12);
    expect(afterY[2]).toBeCloseTo(0, 12);
    expect(afterY[3]).toBeCloseTo(1, 12);
  });
});
