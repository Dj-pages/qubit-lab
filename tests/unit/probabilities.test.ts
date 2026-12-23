import { describe, expect, it } from "vitest";
import {
  basisLabel,
  formatPercent,
  formatPhaseDegrees,
  formatPhaseRadians,
  formatProbability,
  ketLabel,
  median,
  phaseAngle,
  phaseColor,
  phaseHue,
  probabilitiesFromAmplitudes,
} from "../../web/src/lib/probabilities";

describe("probability helpers", () => {
  it("computes probabilities from interleaved amplitudes", () => {
    const amps = new Float64Array([Math.SQRT1_2, 0, 0, Math.SQRT1_2]);
    const probs = probabilitiesFromAmplitudes(amps);
    expect(probs).toHaveLength(2);
    expect(probs[0]).toBeCloseTo(0.5, 14);
    expect(probs[1]).toBeCloseTo(0.5, 14);
  });

  it("maps phases to a cyclic colour wheel", () => {
    expect(phaseAngle(1, 0)).toBe(0);
    expect(phaseAngle(0, 1)).toBeCloseTo(Math.PI / 2, 14);
    expect(phaseAngle(0, 0)).toBe(0);
    expect(phaseHue(-Math.PI)).toBe(0);
    expect(phaseHue(0)).toBe(180);
    expect(phaseHue(Math.PI)).toBe(0);
    expect(phaseColor(0)).toContain("hsl(180.0");
    expect(formatPhaseRadians(-1)).toBe("-1.000 rad");
    expect(formatPhaseDegrees(Math.PI)).toBe("+180.0°");
  });

  it("formats basis labels with qubit 0 on the right", () => {
    expect(basisLabel(1, 3)).toBe("001");
    expect(basisLabel(4, 3)).toBe("100");
    expect(ketLabel(5, 3)).toBe("|101⟩");
  });

  it("formats tiny and ordinary probabilities", () => {
    expect(formatPercent(0)).toBe("0%");
    expect(formatPercent(0.5)).toBe("50.00%");
    expect(formatPercent(1)).toBe("100.000%");
    expect(formatPercent(1e-6)).toMatch(/e-/);
    expect(formatProbability(0)).toBe("0");
    expect(formatProbability(0.25)).toBe("0.2500");
    expect(formatProbability(1e-6)).toMatch(/e-/);
  });

  it("computes medians", () => {
    expect(median([])).toBeNaN();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([5])).toBe(5);
  });
});
