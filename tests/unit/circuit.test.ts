import { describe, expect, it } from "vitest";
import {
  GROVER_QUBITS,
  GROVER_ROUNDS,
  MAX_COLS,
  MAX_OPS,
  MAX_QUBITS,
  PRESETS,
  buildGroverCircuit,
  circuitFromPreset,
  circuitsEquivalent,
  findOpAt,
  getPreset,
  hasOverlappingOps,
  matchingPreset,
  opOccupiesCell,
  sortOpsByColumn,
  type CircuitOp,
} from "../../web/src/lib/circuit";

describe("circuit structure", () => {
  it("loads all four presets with valid sizes", () => {
    expect(PRESETS.map((preset) => preset.id)).toEqual([
      "superposition",
      "bell",
      "ghz",
      "interference",
    ]);
    for (const preset of PRESETS) {
      expect(preset.nQubits).toBeGreaterThanOrEqual(1);
      expect(preset.nQubits).toBeLessThanOrEqual(MAX_QUBITS);
      expect(preset.cols).toBeLessThanOrEqual(MAX_COLS);
      expect(preset.ops.length).toBeLessThanOrEqual(MAX_OPS);
      expect(hasOverlappingOps(preset.ops)).toBe(false);
      expect(matchingPreset(circuitFromPreset(preset))?.id).toBe(preset.id);
    }
    expect(getPreset("bell").nQubits).toBe(2);
    expect(() => getPreset("missing")).toThrow(/unknown preset/);
  });

  it("finds gates across controlled wires", () => {
    const circuit = circuitFromPreset(getPreset("bell"));
    const cnot = circuit.ops[1];
    expect(findOpAt(circuit, 0, 1)).toBe(cnot);
    expect(findOpAt(circuit, 1, 1)).toBe(cnot);
    expect(findOpAt(circuit, 0, 0)?.type).toBe("1q");
    expect(findOpAt(circuit, 0, 2)).toBeUndefined();
    expect(opOccupiesCell(cnot, 0, 1)).toBe(true);
    expect(opOccupiesCell(cnot, 0, 2)).toBe(false);
  });

  it("sorts by column while preserving insertion order", () => {
    const ops: CircuitOp[] = [
      { type: "1q", gate: "x", target: 0, col: 2 },
      { type: "1q", gate: "h", target: 0, col: 0 },
      { type: "1q", gate: "y", target: 1, col: 2 },
    ];
    expect(sortOpsByColumn(ops).map((op) => op.type === "1q" ? op.gate : "c")).toEqual([
      "h",
      "x",
      "y",
    ]);
  });

  it("compares circuits independent of op order", () => {
    const a = circuitFromPreset(getPreset("superposition"));
    const b = circuitFromPreset(getPreset("superposition"));
    b.ops.reverse();
    expect(circuitsEquivalent(a, b)).toBe(true);
    b.ops[0] = { type: "1q", gate: "x", target: 0, col: 0 };
    expect(circuitsEquivalent(a, b)).toBe(false);
  });

  it("flags overlapping gates on the same wire and column", () => {
    const ops: CircuitOp[] = [
      { type: "1q", gate: "h", target: 1, col: 0 },
      { type: "controlled", gate: "x", control: 0, target: 2, col: 0 },
    ];
    expect(hasOverlappingOps(ops)).toBe(true);
    ops[0] = { type: "1q", gate: "h", target: 0, col: 1 };
    expect(hasOverlappingOps(ops)).toBe(false);
  });
});

describe("Grover circuit", () => {
  it("builds 50 rounds with 51 snapshots", () => {
    const { ops, captureAt } = buildGroverCircuit(GROVER_QUBITS, 1234, GROVER_ROUNDS);
    expect(ops.length).toBe(GROVER_QUBITS + GROVER_ROUNDS * (1 + GROVER_QUBITS + 1 + GROVER_QUBITS));
    expect(captureAt).toHaveLength(GROVER_ROUNDS + 1);
    expect(captureAt[0]).toBe(GROVER_QUBITS - 1);
    expect(captureAt[GROVER_ROUNDS]).toBe(ops.length - 1);
    expect(captureAt.every((p, i) => i === 0 || p > captureAt[i - 1])).toBe(true);
    const phases = ops.filter((op) => op.type === "phase");
    expect(phases).toHaveLength(GROVER_ROUNDS * 2);
    expect(phases[0]).toEqual({ type: "phase", index: 1234 });
    expect(phases[1]).toEqual({ type: "phase", index: 0 });
  });

  it("rejects invalid search parameters", () => {
    expect(() => buildGroverCircuit(0, 0, 50)).toThrow();
    expect(() => buildGroverCircuit(4, 16, 50)).toThrow();
    expect(() => buildGroverCircuit(4, -1, 50)).toThrow();
    expect(() => buildGroverCircuit(4, 0, -1)).toThrow();
  });
});
