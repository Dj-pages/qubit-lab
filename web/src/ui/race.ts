import type { EngineClient } from "../engine/engineClient";
import type { EngineTiming, RaceResult } from "../engine/protocol";
import { formatInteger } from "./dom";

const DEFAULT_CONFIG = {
  nQubits: 14,
  depth: 32,
  reps: 4,
  seed: 20261223,
  runs: 9,
};

const RACE_MARKUP = `
  <div class="screen-head">
    <div>
      <p class="eyebrow">03 · Speed race</p>
      <h2>Same circuit. Two WASM builds.</h2>
      <p class="lede">Both engines run the identical deterministic benchmark kernel in this tab. The baseline uses a simple branching update loop; the optimized build adds blocked memory access, SIMD arithmetic and single-qubit gate fusion.</p>
    </div>
    <span class="pill">Local, on-device timing</span>
  </div>

  <div class="race-layout">
    <section class="card race-config-card" aria-labelledby="race-config-title">
      <h3 id="race-config-title">Benchmark settings</h3>
      <div class="race-config-grid">
        <label for="race-qubits">Qubits
          <select id="race-qubits">
            <option value="8">8</option>
            <option value="10">10</option>
            <option value="12">12</option>
            <option value="14" selected>14</option>
            <option value="16">16</option>
          </select>
        </label>
        <label for="race-depth">Layers
          <select id="race-depth">
            <option value="16">16</option>
            <option value="32" selected>32</option>
            <option value="48">48</option>
            <option value="64">64</option>
          </select>
        </label>
        <label for="race-reps">Circuits per run
          <select id="race-reps">
            <option value="1">1</option>
            <option value="2">2</option>
            <option value="4" selected>4</option>
            <option value="8">8</option>
          </select>
        </label>
        <label for="race-runs">Runs
          <select id="race-runs">
            <option value="5">5</option>
            <option value="7">7</option>
            <option value="9" selected>9</option>
            <option value="11">11</option>
          </select>
        </label>
      </div>
      <div class="race-actions">
        <button type="button" class="btn primary" id="race-run">Run race</button>
        <span class="race-hint" id="race-hint">Baseline and optimized run in alternating order; the median is reported.</span>
      </div>
      <p class="status" id="race-status" aria-live="polite">Ready. The optimized engine is required for a race; there is no silent fallback.</p>
    </section>

    <section class="card race-results-card" id="race-result" aria-labelledby="race-results-title" hidden>
      <div class="race-results-head">
        <div>
          <h3 id="race-results-title">Measured median time</h3>
          <p id="race-engine" class="race-engine"></p>
        </div>
        <div class="speedup-box">
          <span>Median speedup</span>
          <strong id="race-speedup">—</strong>
        </div>
      </div>
      <div class="race-bars" aria-label="Median runtime comparison">
        <div class="race-row">
          <div class="race-row-label"><strong>Baseline</strong><span id="race-baseline-label">—</span></div>
          <div class="race-track"><div class="race-fill baseline" id="race-baseline-bar"></div></div>
          <span class="race-time" id="race-baseline-time">—</span>
        </div>
        <div class="race-row">
          <div class="race-row-label"><strong>Optimized</strong><span id="race-optimized-label">—</span></div>
          <div class="race-track"><div class="race-fill optimized" id="race-optimized-bar"></div></div>
          <span class="race-time" id="race-optimized-time">—</span>
        </div>
      </div>
      <p class="race-checksum" id="race-checksum" aria-live="polite"></p>
      <div class="race-detail-grid">
        <div class="stat"><span>Baseline runs</span><strong id="race-baseline-stats">—</strong><small>min / median / max</small></div>
        <div class="stat"><span>Optimized runs</span><strong id="race-optimized-stats">—</strong><small>min / median / max</small></div>
        <div class="stat"><span>Repeat count</span><strong id="race-repeat">—</strong><small>same count for both engines; each timed run ≥ 50 ms</small></div>
        <div class="stat"><span>Work per run</span><strong id="race-work">—</strong><small>amps × layers × circuits × repeats, observations excluded</small></div>
      </div>
    </section>
  </div>

  <section class="card how-card race-notes" aria-labelledby="race-notes-title">
    <h3 id="race-notes-title">What this comparison does and does not mean</h3>
    <div class="how-grid">
      <p><strong>What is compared:</strong> the same C function, <code>qsim_bench_run</code>, compiled twice into WebAssembly. Each layer applies H, Rz and H to one target and then a controlled X or Z. The state-vector updates are ordinary double-precision arithmetic; the checksum confirms both builds computed the same quantum state.</p>
      <p><strong>Why the optimized build is faster:</strong> consecutive single-qubit gates on the same target are folded into one matrix, and the remaining updates avoid a bit test per amplitude. That reduces passes over memory. Timings depend on this device, browser and chosen size.</p>
      <p><strong>Not a quantum speedup:</strong> both engines are classical simulations running locally. A faster simulation does not make a quantum computer faster, and circuit-round counts are not wall-clock time. This benchmark measures C/WebAssembly optimization only.</p>
    </div>
  </section>
`;

function formatMs(ms: number): string {
  if (!Number.isFinite(ms)) {
    return "—";
  }
  if (ms < 10) {
    return `${ms.toFixed(2)} ms`;
  }
  return `${ms.toFixed(1)} ms`;
}

function rangeStats(timing: EngineTiming): string {
  const runs = timing.runs;
  if (runs.length === 0) {
    return "—";
  }
  return `${formatMs(Math.min(...runs))} / ${formatMs(timing.median)} / ${formatMs(Math.max(...runs))}`;
}

export class RaceScreen {
  readonly root: HTMLElement;
  private readonly client: EngineClient;

  private readonly qubitsSelect: HTMLSelectElement;
  private readonly depthSelect: HTMLSelectElement;
  private readonly repsSelect: HTMLSelectElement;
  private readonly runsSelect: HTMLSelectElement;
  private readonly runButton: HTMLButtonElement;
  private readonly statusEl: HTMLElement;
  private readonly hintEl: HTMLElement;
  private readonly resultEl: HTMLElement;
  private readonly engineEl: HTMLElement;
  private readonly speedupEl: HTMLElement;
  private readonly baselineBar: HTMLElement;
  private readonly optimizedBar: HTMLElement;
  private readonly baselineLabel: HTMLElement;
  private readonly optimizedLabel: HTMLElement;
  private readonly baselineTime: HTMLElement;
  private readonly optimizedTime: HTMLElement;
  private readonly checksumEl: HTMLElement;
  private readonly baselineStats: HTMLElement;
  private readonly optimizedStats: HTMLElement;
  private readonly repeatEl: HTMLElement;
  private readonly workEl: HTMLElement;

  private busy = false;
  private active = true;
  private generation = 0;
  private ticker = 0;
  private startedAt = 0;
  private lastResult: RaceResult | null = null;

  constructor(root: HTMLElement, client: EngineClient) {
    this.root = root;
    this.client = client;
    this.root.innerHTML = RACE_MARKUP;

    this.qubitsSelect = this.query<HTMLSelectElement>("#race-qubits");
    this.depthSelect = this.query<HTMLSelectElement>("#race-depth");
    this.repsSelect = this.query<HTMLSelectElement>("#race-reps");
    this.runsSelect = this.query<HTMLSelectElement>("#race-runs");
    this.runButton = this.query<HTMLButtonElement>("#race-run");
    this.statusEl = this.query<HTMLElement>("#race-status");
    this.hintEl = this.query<HTMLElement>("#race-hint");
    this.resultEl = this.query<HTMLElement>("#race-result");
    this.engineEl = this.query<HTMLElement>("#race-engine");
    this.speedupEl = this.query<HTMLElement>("#race-speedup");
    this.baselineBar = this.query<HTMLElement>("#race-baseline-bar");
    this.optimizedBar = this.query<HTMLElement>("#race-optimized-bar");
    this.baselineLabel = this.query<HTMLElement>("#race-baseline-label");
    this.optimizedLabel = this.query<HTMLElement>("#race-optimized-label");
    this.baselineTime = this.query<HTMLElement>("#race-baseline-time");
    this.optimizedTime = this.query<HTMLElement>("#race-optimized-time");
    this.checksumEl = this.query<HTMLElement>("#race-checksum");
    this.baselineStats = this.query<HTMLElement>("#race-baseline-stats");
    this.optimizedStats = this.query<HTMLElement>("#race-optimized-stats");
    this.repeatEl = this.query<HTMLElement>("#race-repeat");
    this.workEl = this.query<HTMLElement>("#race-work");

    this.qubitsSelect.value = String(DEFAULT_CONFIG.nQubits);
    this.depthSelect.value = String(DEFAULT_CONFIG.depth);
    this.repsSelect.value = String(DEFAULT_CONFIG.reps);
    this.runsSelect.value = String(DEFAULT_CONFIG.runs);
    this.runButton.addEventListener("click", () => void this.run());
    this.updateHint();
    for (const select of [
      this.qubitsSelect,
      this.depthSelect,
      this.repsSelect,
      this.runsSelect,
    ]) {
      select.addEventListener("change", () => this.updateHint());
    }
  }

  private query<T extends HTMLElement>(selector: string): T {
    const node = this.root.querySelector<T>(selector);
    if (!node) {
      throw new Error(`missing race element: ${selector}`);
    }
    return node;
  }

  setActive(active: boolean): void {
    this.active = active;
  }

  private config() {
    const nQubits = Number(this.qubitsSelect.value);
    const depth = Number(this.depthSelect.value);
    const reps = Number(this.repsSelect.value);
    const runs = Number(this.runsSelect.value);
    return { nQubits, depth, reps, runs, seed: DEFAULT_CONFIG.seed };
  }

  private updateHint(): void {
    const { nQubits, depth, reps, runs } = this.config();
    const states = 1 << nQubits;
    this.hintEl.textContent = `${formatInteger(states)} amplitudes · ${formatInteger(depth * reps)} base layers per run · ${runs} timed runs each, repeated to last at least 50 ms. The repeat count is calibrated for both engines and shown with the results.`;
  }

  private setBusy(busy: boolean): void {
    this.busy = busy;
    this.runButton.disabled = busy;
    this.runButton.textContent = busy ? "Racing…" : "Run race";
    for (const select of [
      this.qubitsSelect,
      this.depthSelect,
      this.repsSelect,
      this.runsSelect,
    ]) {
      select.disabled = busy;
    }
  }

  private startTicker(): void {
    this.stopTicker();
    this.startedAt = performance.now();
    this.ticker = window.setInterval(() => {
      if (!this.busy) {
        return;
      }
      const seconds = (performance.now() - this.startedAt) / 1000;
      this.statusEl.textContent = `Racing baseline against optimized in the WASM worker… ${seconds.toFixed(1)} s`;
    }, 100);
  }

  private stopTicker(): void {
    if (this.ticker !== 0) {
      window.clearInterval(this.ticker);
      this.ticker = 0;
    }
  }

  private async run(): Promise<void> {
    if (this.busy) {
      return;
    }
    const generation = ++this.generation;
    this.setBusy(true);
    this.lastResult = null;
    this.startTicker();
    const config = this.config();
    this.statusEl.textContent = "Racing baseline against optimized in the WASM worker… 0.0 s";
    this.statusEl.dataset.state = "running";
    try {
      const result = await this.client.race(config);
      if (generation !== this.generation) {
        return;
      }
      this.lastResult = result;
      this.renderResult(result);
      this.statusEl.dataset.state = "done";
      this.statusEl.textContent = `Finished in ${((performance.now() - this.startedAt) / 1000).toFixed(1)} s. Timings are local to this browser and machine.`;
    } catch (error) {
      if (generation !== this.generation) {
        return;
      }
      this.resultEl.hidden = true;
      this.statusEl.dataset.state = "error";
      this.statusEl.textContent = `Race failed: ${
        error instanceof Error ? error.message : String(error)
      }. The optimized engine must load successfully; no baseline-only result is shown.`;
    } finally {
      if (generation === this.generation) {
        this.stopTicker();
        this.setBusy(false);
      }
    }
  }

  private renderResult(result: RaceResult): void {
    const { baseline, optimized, config, optimizedEngine } = result;
    this.resultEl.hidden = false;
    this.engineEl.textContent = `Optimized build: ${optimizedEngine} · seed ${config.seed} · repeat count ×${formatInteger(config.repeatCount)}`;
    const speedup =
      optimized.median > 0 ? baseline.median / optimized.median : Number.NaN;
    this.speedupEl.textContent = Number.isFinite(speedup)
      ? `${speedup.toFixed(2)}×`
      : "—";
    this.speedupEl.dataset.speedup = Number.isFinite(speedup)
      ? speedup.toFixed(4)
      : "";

    const maxTime = Math.max(baseline.median, optimized.median, 0.001);
    this.baselineBar.style.width = `${Math.max(2, (baseline.median / maxTime) * 100)}%`;
    this.optimizedBar.style.width = `${Math.max(2, (optimized.median / maxTime) * 100)}%`;

    this.baselineLabel.textContent = "branching update loop";
    this.optimizedLabel.textContent = this.optimizedDescription(optimizedEngine);
    this.baselineTime.textContent = formatMs(baseline.median);
    this.optimizedTime.textContent = formatMs(optimized.median);
    this.baselineTime.dataset.minMs = Math.min(...baseline.runs).toFixed(3);
    this.optimizedTime.dataset.minMs = Math.min(...optimized.runs).toFixed(3);
    this.baselineStats.textContent = rangeStats(baseline);
    this.optimizedStats.textContent = rangeStats(optimized);
    this.repeatEl.textContent = `×${formatInteger(config.repeatCount)}`;
    this.repeatEl.dataset.repeatCount = String(config.repeatCount);
    this.workEl.textContent = `${formatInteger(1 << config.nQubits)} amps × ${config.depth} layers × ${config.reps} circuits × ${formatInteger(config.repeatCount)} repeats`;

    const diff = Math.abs(baseline.checksum - optimized.checksum);
    const tolerance = 1e-9 * Math.max(1, Math.abs(baseline.checksum));
    const same = Number.isFinite(diff) && diff <= tolerance;
    this.checksumEl.dataset.match = String(same);
    this.checksumEl.classList.toggle("match", same);
    this.checksumEl.classList.toggle("mismatch", !same);
    this.checksumEl.textContent = same
      ? `Checksums agree (${baseline.checksum.toFixed(6)} vs ${optimized.checksum.toFixed(6)}), so both builds produced the same final state up to floating-point rounding.`
      : `Checksums differ (${baseline.checksum.toFixed(6)} vs ${optimized.checksum.toFixed(6)}). Treat this timing comparison as invalid and report the mismatch.`;
  }

  private optimizedDescription(engine: string): string {
    if (engine.includes("SIMD")) {
      return "blocked loop + fusion + SIMD";
    }
    return "blocked loop + fusion";
  }
}
