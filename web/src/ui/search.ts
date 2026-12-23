import type { EngineClient } from "../engine/engineClient";
import {
  GROVER_BOXES,
  GROVER_QUBITS,
  GROVER_ROUNDS,
  buildGroverCircuit,
} from "../lib/circuit";
import { formatPercent } from "../lib/probabilities";
import { clamp, formatInteger } from "./dom";

const GRID_SIDE = 64;
const UNIFORM = 1 / GROVER_BOXES;

const SEARCH_MARKUP = `
  <div class="screen-head">
    <div>
      <p class="eyebrow">01 · Quantum search</p>
      <h2>Find one box among 4,096</h2>
      <p class="lede">Hide an item in a 64 × 64 grid, then watch Grover's algorithm amplify that box's probability over 50 simulated rounds.</p>
    </div>
    <span class="pill">12 simulated qubits</span>
  </div>

  <div class="search-layout">
    <div class="card game-card">
      <div class="canvas-frame choosing" id="search-frame">
        <canvas id="search-canvas" aria-label="64 by 64 grid of boxes. Brighter boxes have higher probability."></canvas>
        <canvas id="search-loupe" class="loupe" hidden aria-hidden="true"></canvas>
        <div class="canvas-prompt" id="search-prompt">Tap, click or drag on the grid to hide an item</div>
      </div>
      <div class="controls" aria-label="Search playback controls">
        <button type="button" class="btn primary" id="search-play">Play</button>
        <button type="button" class="btn" id="search-step">Step</button>
        <button type="button" class="btn" id="search-reset">Reset</button>
        <button type="button" class="btn ghost" id="search-random">Hide random box</button>
        <label class="speed-control" for="search-speed">
          <span>Speed</span>
          <input id="search-speed" type="range" min="1" max="16" step="1" value="4" />
          <output id="search-speed-out" for="search-speed">4 rounds/s</output>
        </label>
      </div>
      <p class="status" id="search-status" aria-live="polite">Choose a box to hide the item.</p>
      <p class="canvas-legend"><span class="legend-dot bright"></span> Brighter = more probable <span class="legend-dot gold"></span> Gold = hidden box</p>
    </div>

    <aside class="search-side" aria-label="Search statistics">
      <div class="card stats-card">
        <div class="stat">
          <span>Grover rounds</span>
          <strong id="search-round">0</strong>
          <small>of 50 simulated rounds</small>
        </div>
        <div class="stat">
          <span>Classical one-by-one search</span>
          <strong id="search-classical">—</strong>
          <small id="search-classical-note">for this box in row order</small>
        </div>
        <div class="stat">
          <span>Probability of the hidden box</span>
          <strong id="search-prob">—</strong>
          <small id="search-engine">engine loading…</small>
        </div>
        <div class="stat stat-compare" id="search-compare">
          <span>Comparison</span>
          <p>An average sequential search opens <strong>2,048</strong> boxes; the worst case opens <strong>4,096</strong>. Grover's circuit uses <strong>50</strong> rounds.</p>
        </div>
      </div>
      <div class="card note-card">
        <h3>What to watch</h3>
        <ol class="watch-list">
          <li>Every box starts equally likely.</li>
          <li>Each round nudges probability toward the box you hid.</li>
          <li>After 50 rounds, the hidden box should pass 99%.</li>
          <li>Brightness is probability, not a measurement count.</li>
        </ol>
      </div>
    </aside>
  </div>

  <section class="card how-card" aria-labelledby="how-title">
    <h3 id="how-title">How this works</h3>
    <div class="how-grid">
      <p>The 12-qubit state holds 4,096 amplitudes. Hadamards spread probability evenly across all boxes. In each round, a phase flip marks the hidden box, then a diffusion step makes the amplitudes interfere so the marked box grows and the others shrink.</p>
      <p><strong>The oracle is simulated.</strong> This program knows which box you hid: it stores that box's index. It uses that knowledge only to pass the index to a phase flip at the start of each round; the rest of the circuit is the same wherever the box is. A physical Grover search would need a real oracle that recognises a solution without the author handing it the answer.</p>
      <p>Everything runs as ordinary C compiled to WebAssembly on this device. These are simulated gate updates, not operations on quantum hardware. The 50-round and classical-search comparison explains the circuit; it is not a measured runtime speedup.</p>
    </div>
  </section>
`;

export class SearchScreen {
  readonly root: HTMLElement;
  private readonly client: EngineClient;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly frame: HTMLElement;
  private readonly loupe: HTMLCanvasElement;
  private readonly loupeCtx: CanvasRenderingContext2D;
  private readonly prompt: HTMLElement;
  private readonly playButton: HTMLButtonElement;
  private readonly stepButton: HTMLButtonElement;
  private readonly resetButton: HTMLButtonElement;
  private readonly randomButton: HTMLButtonElement;
  private readonly speedInput: HTMLInputElement;
  private readonly speedOutput: HTMLOutputElement;
  private readonly status: HTMLElement;
  private readonly roundEl: HTMLElement;
  private readonly classicalEl: HTMLElement;
  private readonly classicalNote: HTMLElement;
  private readonly probabilityEl: HTMLElement;
  private readonly engineEl: HTMLElement;

  private hiddenBox: number | null = null;
  private snapshots: Float64Array[] | null = null;
  private round = 0;
  private playing = false;
  private loading = false;
  private generation = 0;
  private engineUsed = "";
  private errorMessage = "";
  private speed = 4;
  private elapsed = 0;
  private lastTick = 0;
  private animationFrame = 0;
  private active = true;

  private lastDisplay: Float64Array;
  private pixelSize = 0;

  private selectingPointer: number | null = null;
  private hoverCell = 0;

  private resizeObserver: ResizeObserver | null = null;

  constructor(root: HTMLElement, client: EngineClient) {
    this.root = root;
    this.client = client;
    this.root.innerHTML = SEARCH_MARKUP;

    this.canvas = this.query<HTMLCanvasElement>("#search-canvas");
    this.frame = this.query<HTMLElement>("#search-frame");
    this.loupe = this.query<HTMLCanvasElement>("#search-loupe");
    this.prompt = this.query<HTMLElement>("#search-prompt");
    this.playButton = this.query<HTMLButtonElement>("#search-play");
    this.stepButton = this.query<HTMLButtonElement>("#search-step");
    this.resetButton = this.query<HTMLButtonElement>("#search-reset");
    this.randomButton = this.query<HTMLButtonElement>("#search-random");
    this.speedInput = this.query<HTMLInputElement>("#search-speed");
    this.speedOutput = this.query<HTMLOutputElement>("#search-speed-out");
    this.status = this.query<HTMLElement>("#search-status");
    this.roundEl = this.query<HTMLElement>("#search-round");
    this.classicalEl = this.query<HTMLElement>("#search-classical");
    this.classicalNote = this.query<HTMLElement>("#search-classical-note");
    this.probabilityEl = this.query<HTMLElement>("#search-prob");
    this.engineEl = this.query<HTMLElement>("#search-engine");

    const ctx = this.canvas.getContext("2d");
    const loupeCtx = this.loupe.getContext("2d");
    if (!ctx || !loupeCtx) {
      throw new Error("2D canvas is not available");
    }
    this.ctx = ctx;
    this.loupeCtx = loupeCtx;

    this.lastDisplay = new Float64Array(GROVER_BOXES).fill(UNIFORM);
    this.bindEvents();
    this.updateControls();
    this.updateStats(this.lastDisplay);
    this.updateStatus();

    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.redraw());
      this.resizeObserver.observe(this.frame);
    }
    this.redraw();
  }

  private query<T extends HTMLElement>(selector: string): T {
    const node = this.root.querySelector<T>(selector);
    if (!node) {
      throw new Error(`missing search element: ${selector}`);
    }
    return node;
  }

  private bindEvents(): void {
    this.playButton.addEventListener("click", () => this.togglePlay());
    this.stepButton.addEventListener("click", () => this.step());
    this.resetButton.addEventListener("click", () => this.reset());
    this.randomButton.addEventListener("click", () => this.hideRandom());
    this.speedInput.addEventListener("input", () => {
      this.speed = Number(this.speedInput.value);
      this.speedOutput.textContent = `${this.speed} rounds/s`;
    });

    this.canvas.addEventListener("pointerdown", (event) => this.onPointerDown(event));
    window.addEventListener("pointermove", (event) => this.onPointerMove(event));
    window.addEventListener("pointerup", (event) => this.onPointerUp(event));
    window.addEventListener("pointercancel", (event) => this.onPointerCancel(event));
    this.canvas.addEventListener("lostpointercapture", () => this.cancelSelection());
  }

  setActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.pause();
    } else {
      this.redraw();
    }
  }

  private isChoosing(): boolean {
    return this.hiddenBox === null && !this.loading;
  }

  private redraw(): void {
    this.draw(this.lastDisplay);
  }

  private resizeCanvas(cssSize: number): CanvasRenderingContext2D {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelSize = Math.max(1, Math.round(cssSize * dpr));
    if (this.pixelSize !== pixelSize || this.canvas.width !== pixelSize) {
      this.canvas.width = pixelSize;
      this.canvas.height = pixelSize;
      this.pixelSize = pixelSize;
    }
    this.ctx.setTransform(pixelSize / cssSize, 0, 0, pixelSize / cssSize, 0, 0);
    return this.ctx;
  }

  private cellColor(probability: number, hidden: boolean): string {
    const brightness = Math.pow(clamp(probability, 0, 1), 0.25);
    const alpha = Math.min(1, 0.035 + 0.965 * brightness);
    if (hidden) {
      return `rgba(255, 198, 76, ${alpha})`;
    }
    return `rgba(73, 185, 255, ${alpha})`;
  }

  private draw(probs: Float64Array): void {
    const rect = this.canvas.getBoundingClientRect();
    const size = Math.min(rect.width, rect.height);
    if (size < 1) {
      return;
    }
    const ctx = this.resizeCanvas(size);
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = "#040a14";
    ctx.fillRect(0, 0, size, size);

    const cell = size / GRID_SIDE;
    const gap = Math.max(0.35, cell * 0.1);
    const fill = Math.max(0.5, cell - gap);
    const offset = gap / 2;

    for (let index = 0; index < GROVER_BOXES; index++) {
      const row = Math.floor(index / GRID_SIDE);
      const col = index % GRID_SIDE;
      ctx.fillStyle = this.cellColor(probs[index] ?? 0, index === this.hiddenBox);
      ctx.fillRect(col * cell + offset, row * cell + offset, fill, fill);
    }

    if (this.hiddenBox !== null) {
      const row = Math.floor(this.hiddenBox / GRID_SIDE);
      const col = this.hiddenBox % GRID_SIDE;
      const inset = Math.max(0.6, cell * 0.16);
      ctx.strokeStyle = "rgba(255, 235, 184, 0.95)";
      ctx.lineWidth = Math.max(1, cell * 0.12);
      ctx.strokeRect(
        col * cell + inset,
        row * cell + inset,
        Math.max(0.5, cell - 2 * inset),
        Math.max(0.5, cell - 2 * inset),
      );
    }
  }

  private cellFromPoint(clientX: number, clientY: number): number | null {
    const rect = this.canvas.getBoundingClientRect();
    if (
      clientX < rect.left ||
      clientY < rect.top ||
      clientX > rect.right ||
      clientY > rect.top + rect.height
    ) {
      return null;
    }
    const col = Math.floor(((clientX - rect.left) / rect.width) * GRID_SIDE);
    const row = Math.floor(((clientY - rect.top) / rect.height) * GRID_SIDE);
    const clampedCol = clamp(col, 0, GRID_SIDE - 1);
    const clampedRow = clamp(row, 0, GRID_SIDE - 1);
    return clampedRow * GRID_SIDE + clampedCol;
  }

  private onPointerDown(event: PointerEvent): void {
    if (!this.isChoosing() || this.selectingPointer !== null) {
      return;
    }
    if (event.button !== undefined && event.button !== 0) {
      return;
    }
    const cell = this.cellFromPoint(event.clientX, event.clientY);
    if (cell === null) {
      return;
    }
    event.preventDefault();
    this.selectingPointer = event.pointerId;
    this.hoverCell = cell;
    try {
      this.canvas.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is an enhancement; window listeners still work.
    }
    this.frame.classList.add("selecting");
    this.showLoupe(event);
  }

  private onPointerMove(event: PointerEvent): void {
    if (this.selectingPointer !== event.pointerId) {
      return;
    }
    const cell = this.cellFromPoint(event.clientX, event.clientY);
    if (cell !== null) {
      this.hoverCell = cell;
    }
    this.showLoupe(event);
  }

  private onPointerUp(event: PointerEvent): void {
    if (this.selectingPointer !== event.pointerId) {
      return;
    }
    const cell = this.cellFromPoint(event.clientX, event.clientY) ?? this.hoverCell;
    const inside = this.cellFromPoint(event.clientX, event.clientY) !== null;
    this.endSelection();
    if (inside && this.isChoosing()) {
      this.chooseBox(cell);
    }
  }

  private onPointerCancel(event: PointerEvent): void {
    if (this.selectingPointer === event.pointerId) {
      this.cancelSelection();
    }
  }

  private cancelSelection(): void {
    if (this.selectingPointer === null) {
      return;
    }
    this.endSelection();
  }

  private endSelection(): void {
    const pointerId = this.selectingPointer;
    this.selectingPointer = null;
    this.frame.classList.remove("selecting");
    this.loupe.hidden = true;
    if (pointerId !== null) {
      try {
        this.canvas.releasePointerCapture(pointerId);
      } catch {
        // The pointer may already have been released by the browser.
      }
    }
    if (this.hiddenBox === null) {
      this.prompt.hidden = false;
      this.prompt.textContent = "Tap, click or drag on the grid to hide an item";
    }
  }

  private showLoupe(event: PointerEvent): void {
    const frameRect = this.frame.getBoundingClientRect();
    const size = 120;
    const left = clamp(
      event.clientX - frameRect.left - size / 2,
      6,
      Math.max(6, frameRect.width - size - 6),
    );
    const above = event.clientY - frameRect.top - size - 18;
    const top =
      above >= 6
        ? above
        : clamp(
            event.clientY - frameRect.top + 24,
            6,
            Math.max(6, frameRect.height - size - 6),
          );
    Object.assign(this.loupe.style, {
      left: `${left}px`,
      top: `${top}px`,
    });

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.round(size * dpr);
    if (this.loupe.width !== px) {
      this.loupe.width = px;
      this.loupe.height = px;
    }
    const ctx = this.loupeCtx;
    ctx.setTransform(px / size, 0, 0, px / size, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = "#06101e";
    ctx.fillRect(0, 0, size, size);

    const centerRow = Math.floor(this.hoverCell / GRID_SIDE);
    const centerCol = this.hoverCell % GRID_SIDE;
    const span = 9;
    const cell = size / span;
    const gap = 1.1;
    for (let dr = -4; dr <= 4; dr++) {
      for (let dc = -4; dc <= 4; dc++) {
        const row = centerRow + dr;
        const col = centerCol + dc;
        const x = (dc + 4) * cell;
        const y = (dr + 4) * cell;
        const isInside = row >= 0 && row < GRID_SIDE && col >= 0 && col < GRID_SIDE;
        if (!isInside) {
          continue;
        }
        const index = row * GRID_SIDE + col;
        const p = this.lastDisplay[index] ?? UNIFORM;
        ctx.fillStyle = this.cellColor(p, dr === 0 && dc === 0);
        ctx.fillRect(x + gap / 2, y + gap / 2, cell - gap, cell - gap);
      }
    }
    const row = Math.floor(this.hoverCell / GRID_SIDE) + 1;
    const col = (this.hoverCell % GRID_SIDE) + 1;
    this.prompt.hidden = false;
    this.prompt.textContent = `Row ${row}, column ${col} — release to hide the item here`;
    this.loupe.hidden = false;
  }

  private hideRandom(): void {
    if (this.loading) {
      return;
    }
    const word = new Uint32Array(1);
    crypto.getRandomValues(word);
    this.chooseBox(word[0] % GROVER_BOXES);
  }

  private chooseBox(index: number): void {
    this.pause();
    this.generation += 1;
    const generation = this.generation;
    this.hiddenBox = clamp(index, 0, GROVER_BOXES - 1);
    this.snapshots = null;
    this.loading = true;
    this.round = 0;
    this.elapsed = 0;
    this.errorMessage = "";
    this.engineUsed = "";
    this.frame.classList.remove("choosing");
    this.prompt.hidden = true;
    this.loupe.hidden = true;
    this.lastDisplay = new Float64Array(GROVER_BOXES).fill(UNIFORM);
    this.redraw();
    this.updateControls();
    this.updateStats(this.lastDisplay);
    this.updateStatus();

    const { ops, captureAt } = buildGroverCircuit(
      GROVER_QUBITS,
      this.hiddenBox,
      GROVER_ROUNDS,
    );

    void this.client
      .simulate({
        engine: "optimized",
        nQubits: GROVER_QUBITS,
        ops,
        captureAt,
      })
      .then((result) => {
        if (generation !== this.generation) {
          return;
        }
        if (result.snapshots.length !== GROVER_ROUNDS + 1) {
          throw new Error("engine returned the wrong number of search rounds");
        }
        if (result.snapshots.some((snapshot) => snapshot.length !== GROVER_BOXES)) {
          throw new Error("engine returned a snapshot with the wrong size");
        }
        this.snapshots = result.snapshots;
        this.engineUsed = result.engineUsed;
        this.loading = false;
        this.round = 0;
        this.elapsed = 0;
        this.setVisual(this.snapshots[0]);
        this.updateControls();
        this.updateStatus();
      })
      .catch((error: unknown) => {
        if (generation !== this.generation) {
          return;
        }
        this.loading = false;
        this.snapshots = null;
        this.hiddenBox = null;
        this.errorMessage =
          error instanceof Error ? error.message : String(error);
        this.frame.classList.add("choosing");
        this.prompt.hidden = false;
        this.prompt.textContent = "Tap, click or drag on the grid to hide an item";
        this.updateControls();
        this.updateStats(this.lastDisplay);
        this.updateStatus();
      });
  }

  private reset(): void {
    this.pause();
    this.generation += 1;
    this.hiddenBox = null;
    this.snapshots = null;
    this.loading = false;
    this.round = 0;
    this.elapsed = 0;
    this.errorMessage = "";
    this.engineUsed = "";
    this.frame.classList.add("choosing");
    this.frame.classList.remove("selecting");
    this.prompt.hidden = false;
    this.prompt.textContent = "Tap, click or drag on the grid to hide an item";
    this.loupe.hidden = true;
    this.lastDisplay = new Float64Array(GROVER_BOXES).fill(UNIFORM);
    this.redraw();
    this.updateControls();
    this.updateStats(this.lastDisplay);
    this.updateStatus();
  }

  private togglePlay(): void {
    if (this.playing) {
      this.pause();
      return;
    }
    if (
      this.loading ||
      this.hiddenBox === null ||
      this.snapshots === null ||
      !this.active
    ) {
      return;
    }
    if (this.round >= GROVER_ROUNDS) {
      this.round = 0;
      this.elapsed = 0;
      this.setVisual(this.snapshots[0]);
    }
    this.playing = true;
    this.lastTick = performance.now();
    this.animationFrame = requestAnimationFrame(this.tick);
    this.updateControls();
    this.updateStatus();
  }

  private pause(): void {
    if (this.animationFrame) {
      cancelAnimationFrame(this.animationFrame);
      this.animationFrame = 0;
    }
    if (!this.playing) {
      return;
    }
    this.playing = false;
    this.updateControls();
    this.updateStatus();
  }

  private step(): void {
    if (
      this.loading ||
      this.hiddenBox === null ||
      this.snapshots === null ||
      this.playing
    ) {
      return;
    }
    if (this.round < GROVER_ROUNDS) {
      this.round += 1;
      this.elapsed = 0;
      this.setVisual(this.snapshots[this.round]);
      this.updateControls();
      this.updateStatus();
    }
  }

  private tick = (now: number): void => {
    if (!this.playing || this.snapshots === null || this.hiddenBox === null) {
      return;
    }
    const deltaSeconds = Math.min(0.25, Math.max(0, (now - this.lastTick) / 1000));
    this.lastTick = now;
    this.elapsed += deltaSeconds * this.speed;

    while (this.elapsed >= 1 && this.round < GROVER_ROUNDS) {
      this.elapsed -= 1;
      this.round += 1;
    }

    if (this.round >= GROVER_ROUNDS) {
      this.round = GROVER_ROUNDS;
      this.elapsed = 0;
      this.playing = false;
      this.animationFrame = 0;
      this.setVisual(this.snapshots[GROVER_ROUNDS]);
      this.updateControls();
      this.updateStatus();
      return;
    }

    const t = clamp(this.elapsed, 0, 1);
    const current = this.snapshots[this.round];
    const next = this.snapshots[this.round + 1];
    let display = current;
    if (t > 0.001) {
      display = new Float64Array(GROVER_BOXES);
      for (let i = 0; i < GROVER_BOXES; i++) {
        display[i] = current[i] + (next[i] - current[i]) * t;
      }
    }
    this.setVisual(display);
    this.updateStatus();
    this.animationFrame = requestAnimationFrame(this.tick);
  };

  private setVisual(probs: Float64Array): void {
    this.lastDisplay = probs;
    this.redraw();
    this.updateStats(probs);
  }

  private updateStats(probs: Float64Array): void {
    this.roundEl.textContent = String(this.round);
    if (this.hiddenBox === null) {
      this.classicalEl.textContent = "—";
      this.classicalNote.textContent = "for this box in row order";
      this.probabilityEl.textContent = "—";
    } else {
      this.classicalEl.textContent = formatInteger(this.hiddenBox + 1);
      this.classicalNote.textContent = "boxes opened in row order (average 2,048 · worst 4,096)";
      this.probabilityEl.textContent = formatPercent(probs[this.hiddenBox] ?? 0);
    }
    if (this.loading) {
      this.engineEl.textContent = "engine computing snapshots…";
    } else if (this.engineUsed) {
      this.engineEl.textContent = `engine: ${this.engineUsed}`;
    } else {
      this.engineEl.textContent = "WASM engine ready on this device";
    }
  }

  private updateControls(): void {
    const unavailable =
      this.loading || this.hiddenBox === null || this.snapshots === null;
    this.playButton.disabled = unavailable;
    this.playButton.textContent = this.playing ? "Pause" : "Play";
    this.stepButton.disabled = unavailable || this.playing;
    this.resetButton.disabled = this.hiddenBox === null && !this.loading;
    this.randomButton.disabled = this.loading;
    this.frame.classList.toggle("choosing", this.isChoosing());
    this.playButton.setAttribute("aria-pressed", String(this.playing));
  }

  private updateStatus(): void {
    if (this.loading) {
      this.status.textContent = "Computing 50 Grover rounds in the WASM worker…";
      return;
    }
    if (this.errorMessage) {
      this.status.textContent = `Engine error: ${this.errorMessage}. Choose a box to try again.`;
      return;
    }
    if (this.hiddenBox === null) {
      this.status.textContent = "Choose a box to hide the item.";
      return;
    }
    if (this.playing) {
      this.status.textContent = "Running: each round shifts probability toward the hidden box.";
      return;
    }
    const p = this.lastDisplay[this.hiddenBox] ?? 0;
    if (this.round >= GROVER_ROUNDS) {
      this.status.textContent = `After 50 rounds the hidden box has ${formatPercent(p)} probability. Reset to hide again.`;
    } else if (this.round === 0) {
      this.status.textContent = "Ready. Press Play or Step through the rounds.";
    } else {
      this.status.textContent = `Paused at round ${this.round}. The hidden box is at ${formatPercent(p)}.`;
    }
  }
}
