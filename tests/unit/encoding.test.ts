import { describe, expect, it } from "vitest";
import {
  CircuitLinkError,
  decodeCircuit,
  decodeShareHash,
  encodeCircuit,
  shareHash,
} from "../../web/src/lib/encoding";
import {
  circuitFromPreset,
  getPreset,
  hasOverlappingOps,
  type CircuitState,
} from "../../web/src/lib/circuit";

function tokenFor(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/u, "");
}

function sample(): CircuitState {
  return {
    nQubits: 3,
    cols: 8,
    ops: [
      { type: "1q", gate: "h", target: 0, col: 0 },
      { type: "1q", gate: "rx", target: 1, col: 1, theta: 1.25 },
      { type: "controlled", gate: "x", control: 0, target: 2, col: 2 },
      { type: "controlled", gate: "z", control: 2, target: 1, col: 3 },
    ],
  };
}

describe("share-link encoding", () => {
  it("round-trips every preset", () => {
    for (const preset of ["superposition", "bell", "ghz", "interference"]) {
      const circuit = circuitFromPreset(getPreset(preset));
      const decoded = decodeCircuit(encodeCircuit(circuit));
      expect(decoded).toEqual(circuit);
    }
  });

  it("round-trips rotations and controlled gates", () => {
    const circuit = sample();
    const decoded = decodeCircuit(encodeCircuit(circuit));
    expect(decoded).toEqual(circuit);
    expect(decodeShareHash(shareHash(circuit))).toEqual(circuit);
  });

  it("returns null for hashes without a circuit", () => {
    expect(decodeShareHash("")).toBeNull();
    expect(decodeShareHash("#builder")).toBeNull();
    expect(decodeShareHash("#search=1")).toBeNull();
  });

  it("uses the documented compact payload shape", () => {
    const encoded = encodeCircuit(circuitFromPreset(getPreset("bell")));
    const text = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
    expect(JSON.parse(text)).toEqual({
      v: 1,
      n: 2,
      c: 8,
      o: [
        ["h", 0, 0],
        ["cx", 0, 1, 1],
      ],
    });
  });

  it("rejects malformed and unsupported payloads", () => {
    const invalidTokens = [
      "",
      "!not-base64!",
      "a",
      tokenFor({ v: 2, n: 2, c: 8, o: [] }),
      tokenFor({ v: 1, n: 0, c: 8, o: [] }),
      tokenFor({ v: 1, n: 9, c: 8, o: [] }),
      tokenFor({ v: 1, n: 2, c: 4, o: [] }),
      tokenFor({ v: 1, n: 2, c: 99, o: [] }),
      tokenFor({ v: 1, n: 2, c: 8, o: "nope" }),
      tokenFor({ v: 1, n: 2, c: 8, o: [["h", 0]] }),
      tokenFor({ v: 1, n: 2, c: 8, o: [["nope", 0, 0]] }),
      tokenFor({ v: 1, n: 2, c: 8, o: [["h", 2, 0]] }),
      tokenFor({ v: 1, n: 2, c: 8, o: [["h", 0, 8]] }),
      tokenFor({ v: 1, n: 2, c: 8, o: [["rx", 0, 0]] }),
      tokenFor({ v: 1, n: 2, c: 8, o: [["rx", 0, 0, "1.0"]] }),
      tokenFor({ v: 1, n: 2, c: 8, o: [["rx", 0, 0, 7]] }),
      tokenFor({ v: 1, n: 2, c: 8, o: [["cx", 0, 0, 0]] }),
      tokenFor({ v: 1, n: 2, c: 8, o: [["cx", 0, 1]] }),
      tokenFor({ v: 1, n: 2, c: 8, o: [["h", 0, 0, 1]] }),
    ];
    for (const token of invalidTokens) {
      expect(() => decodeCircuit(token), token).toThrow(CircuitLinkError);
    }
  });

  it("rejects overlapping operations", () => {
    const token = tokenFor({
      v: 1,
      n: 2,
      c: 8,
      o: [
        ["h", 0, 0],
        ["x", 0, 0],
      ],
    });
    expect(() => decodeCircuit(token)).toThrow(/same wire/);
  });

  it("rejects invalid UTF-8 and huge tokens", () => {
    expect(() => decodeCircuit("____")).toThrow(CircuitLinkError);
    expect(() => decodeCircuit("A".repeat(9000))).toThrow(CircuitLinkError);
  });

  it("refuses to encode outside the editor limits", () => {
    const bad = { nQubits: 2, cols: 8, ops: Array.from({ length: 257 }, (_, i) => ({
      type: "1q" as const,
      gate: "h" as const,
      target: 0,
      col: i % 8,
    })) };
    expect(hasOverlappingOps(bad.ops)).toBe(true);
    expect(() => encodeCircuit(bad)).toThrow(CircuitLinkError);
    expect(() => encodeCircuit({ nQubits: 9, cols: 8, ops: [] })).toThrow(CircuitLinkError);
  });
});
