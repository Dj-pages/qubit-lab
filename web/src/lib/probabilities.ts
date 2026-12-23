export const TAU = Math.PI * 2;

export function probabilitiesFromAmplitudes(
  amplitudes: ArrayLike<number>,
): Float64Array {
  const dim = Math.floor(amplitudes.length / 2);
  const probs = new Float64Array(dim);
  for (let i = 0; i < dim; i++) {
    const re = amplitudes[2 * i];
    const im = amplitudes[2 * i + 1];
    probs[i] = re * re + im * im;
  }
  return probs;
}

export function phaseAngle(re: number, im: number): number {
  if (re === 0 && im === 0) {
    return 0;
  }
  return Math.atan2(im, re);
}

/** Phase [−π, π] to a cyclic hue on the HSL colour wheel. */
export function phaseHue(phase: number): number {
  const wrapped = ((phase + Math.PI) % TAU + TAU) % TAU;
  return (wrapped / TAU) * 360;
}

export function phaseColor(phase: number): string {
  return `hsl(${phaseHue(phase).toFixed(1)} 82% 58%)`;
}

export function formatPhaseRadians(phase: number): string {
  return `${phase >= 0 ? "+" : ""}${phase.toFixed(3)} rad`;
}

export function formatPhaseDegrees(phase: number): string {
  const degrees = (phase * 180) / Math.PI;
  return `${degrees >= 0 ? "+" : ""}${degrees.toFixed(1)}°`;
}

export function basisLabel(index: number, nQubits: number): string {
  return index.toString(2).padStart(nQubits, "0");
}

export function ketLabel(index: number, nQubits: number): string {
  return `|${basisLabel(index, nQubits)}⟩`;
}

export function formatPercent(probability: number): string {
  const p = Math.max(0, probability);
  if (p === 0) {
    return "0%";
  }
  if (p < 0.0001) {
    return `${(p * 100).toExponential(2)}%`;
  }
  if (p < 0.001) {
    return `${(p * 100).toFixed(4)}%`;
  }
  if (p < 0.1) {
    return `${(p * 100).toFixed(3)}%`;
  }
  if (p >= 0.99) {
    return `${(p * 100).toFixed(3)}%`;
  }
  return `${(p * 100).toFixed(2)}%`;
}

export function formatProbability(probability: number): string {
  if (probability === 0) {
    return "0";
  }
  return probability < 0.0001
    ? probability.toExponential(2)
    : probability.toFixed(4);
}

export function median(values: readonly number[]): number {
  if (values.length === 0) {
    return Number.NaN;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}
