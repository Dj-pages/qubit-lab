import type { EngineClient } from "../engine/engineClient";
import {
  MAX_COLS,
  MAX_OPS,
  MAX_QUBITS,
  MIN_QUBITS,
  PRESETS,
  circuitFromPreset,
  cloneCircuit,
  findOpAt,
  matchingPreset,
  opRowRange,
  sortOpsByColumn,
  type CircuitOp,
  type CircuitState,
} from "../lib/circuit";
import {
  decodeShareHash,
  encodeCircuit,
  shareHash,
} from "../lib/encoding";
import {
  DEFAULT_THETA,
  GATE_NAMES,
  formatRadians,
  gateDisplayName,
  isRotationGate,
  normalizeTheta,
  type OneQGate,
} from "../lib/gates";
import {
  basisLabel,
  formatPhaseDegrees,
  formatPhaseRadians,
  formatProbability,
  ketLabel,
  phaseAngle,
  phaseColor,
  probabilitiesFromAmplitudes,
} from "../lib/probabilities";
import { button, clamp, clearChildren, el, formatInteger } from "./dom";

type Tool = "select" | OneQGate | "cx" | "cz";

interface PendingControl {
  row: number;
  col: number;
}

type BuildCell = HTMLButtonElement;

const ROTATION_TOOLS: readonly string[] = ["rx", "ry", "rz"];
const SHOTS = 1000;

const BUILDER_MARKUP = `
  <div class="screen-head">
    <div>
      <p class="eyebrow">02 · Circuit builder</p>
      <h2>Build a circuit, see its state</h2>
      <p class="lede">Place gates on up to eight qubits with mouse, touch or drag. Probabilities and phase colours update live, presets are checked against Qiskit, and a circuit can be shared in the URL.</p>
    </div>
    <span class="pill">Up to 8 qubits</span>
  </div>

  <div class="card builder-card">
    <div class="builder-topbar">
      <div class="preset-block">
        <span class="control-label">Presets</span>
        <div class="preset-buttons" id="builder-presets" role="group" aria-label="Circuit presets"></div>
      </div>
      <div class="builder-actions">
        <label class="qubit-select" for="builder-qubits">Qubits
          <select id="builder-qubits"></select>
        </label>
        <button type="button" class="btn small" id="builder-add-col">+ Column</button>
        <button type="button" class="btn small" id="builder-undo">Undo</button>
        <button type="button" class="btn small danger" id="builder-delete">Delete gate</button>
        <button type="button" class="btn small" id="builder-clear">Clear</button>
      </div>
    </div>

    <div class="notice" id="builder-notice" role="status" hidden></div>

    <div class="palette" id="builder-palette" role="toolbar" aria-label="Gate palette">
      <button type="button" class="palette-btn active" data-tool="select" title="Select, inspect and delete gates">Select</button>
      <span class="palette-divider" aria-hidden="true"></span>
      <button type="button" class="palette-btn gate-h" data-tool="h" title="Hadamard">H</button>
      <button type="button" class="palette-btn gate-x" data-tool="x" title="Pauli X">X</button>
      <button type="button" class="palette-btn gate-y" data-tool="y" title="Pauli Y">Y</button>
      <button type="button" class="palette-btn gate-z" data-tool="z" title="Pauli Z">Z</button>
      <button type="button" class="palette-btn gate-s" data-tool="s" title="Phase S">S</button>
      <button type="button" class="palette-btn gate-t" data-tool="t" title="T gate">T</button>
      <button type="button" class="palette-btn gate-r" data-tool="rx" title="X rotation">Rx</button>
      <button type="button" class="palette-btn gate-r" data-tool="ry" title="Y rotation">Ry</button>
      <button type="button" class="palette-btn gate-r" data-tool="rz" title="Z rotation">Rz</button>
      <button type="button" class="palette-btn gate-c" data-tool="cx" title="Controlled X (CNOT)">CNOT</button>
      <button type="button" class="palette-btn gate-c" data-tool="cz" title="Controlled Z">CZ</button>
    </div>

    <div class="angle-row">
      <label class="angle-control" for="builder-theta">
        <span>Rotation angle θ</span>
        <input id="builder-theta" type="range" min="-6.28" max="6.28" step="0.01" value="1.57" />
        <output id="builder-theta-out" for="builder-theta">+1.570 rad</output>
      </label>
      <p class="palette-hint">Drag a gate from the palette onto a cell, or choose it and tap a cell. For CNOT/CZ choose the control, then the target in the same column. With Select, tap a gate and use Delete or Undo. Esc cancels.</p>
    </div>

    <div class="grid-scroll" id="builder-grid-scroll" tabindex="0" aria-label="Circuit grid, scroll horizontally for more steps">
      <div class="circuit-grid" id="builder-grid"></div>
    </div>
    <p class="status" id="builder-status" aria-live="polite"></p>
  </div>

  <div class="builder-lower">
    <section class="card viz-card" id="builder-viz-card" aria-labelledby="builder-viz-title">
      <div class="viz-head">
        <div>
          <h3 id="builder-viz-title">Final probabilities</h3>
          <p>Bar height is probability; bar colour is the phase of that basis amplitude.</p>
        </div>
        <div class="phase-legend" aria-label="Phase colour legend from minus pi to plus pi">
          <span>−π</span><span class="phase-gradient"></span><span>+π</span>
        </div>
      </div>
      <div class="phase-readout" id="builder-readout" aria-live="polite">Hover or tap a probability bar to read its phase as text.</div>
      <div class="prob-bars" id="builder-bars" role="group" aria-label="Measurement probabilities"></div>
      <p class="viz-foot">Basis labels use q<sub>0</sub> as the least-significant (rightmost) bit, matching Qiskit. Probability 0 hides the bar.</p>
    </section>

    <aside class="builder-side">
      <section class="card share-card" aria-labelledby="builder-share-title">
        <h3 id="builder-share-title">Share this circuit</h3>
        <p>The gate list is encoded in the URL hash and stays in your browser. Links are validated before use.</p>
        <button type="button" class="btn primary" id="builder-share">Create share link</button>
        <p class="status" id="builder-share-status" aria-live="polite"></p>
        <input type="text" class="share-url" id="builder-share-url" readonly hidden aria-label="Shareable circuit link" />
      </section>

      <section class="card measure-card" aria-labelledby="builder-measure-title">
        <h3 id="builder-measure-title">Measure</h3>
        <p>Sample the current final state 1,000 times using the engine's <code>qsim_sample</code> function.</p>
        <button type="button" class="btn primary" id="builder-measure">Measure 1,000 shots</button>
        <p class="status" id="builder-measure-status" aria-live="polite">No shots yet.</p>
        <div class="shot-results" id="builder-shots" hidden></div>
      </section>
    </aside>
  </div>
`;

export class BuilderScreen {
  readonly root: HTMLElement;
  private readonly client: EngineClient;

  private readonly gridEl!: HTMLElement;
  private readonly gridScroll!: HTMLElement;
  private readonly presetsEl!: HTMLElement;
  private readonly qubitsSelect!: HTMLSelectElement;
  private readonly noticeEl!: HTMLElement;
  private readonly statusEl!: HTMLElement;
  private readonly addColButton!: HTMLButtonElement;
  private readonly undoButton!: HTMLButtonElement;
  private readonly deleteButton!: HTMLButtonElement;
  private readonly clearButton!: HTMLButtonElement;
  private readonly paletteEl!: HTMLElement;
  private readonly thetaInput!: HTMLInputElement;
  private readonly thetaOutput!: HTMLOutputElement;
  private readonly vizCard!: HTMLElement;
  private readonly readoutEl!: HTMLElement;
  private readonly barsEl!: HTMLElement;
  private readonly shareButton!: HTMLButtonElement;
  private readonly shareStatus!: HTMLElement;
  private readonly shareInput!: HTMLInputElement;
  private readonly measureButton!: HTMLButtonElement;
  private readonly measureStatus!: HTMLElement;
  private readonly shotsEl!: HTMLElement;

  private nQubits = 2;
  private cols = 8;
  private ops: CircuitOp[] = [];
  private armedTool: Tool = "select";
  private pendingControl: PendingControl | null = null;
  private selectedOp: CircuitOp | null = null;
  private theta = DEFAULT_THETA;
  private undoStack: CircuitState[] = [];
  private noticeMessage = "";

  private simGeneration = 0;
  private measureGeneration = 0;
  private simBusy = false;
  private measureBusy = false;
  private lastAmplitudes: Float64Array | null = null;
  private lastProbabilities: Float64Array | null = null;
  private lastBasisQubits = 0;
  private lastEngine = "";
  private lastReadoutIndex: number | null = null;

  private dragState: {
    pointerId: number;
    tool: Tool;
    button: HTMLButtonElement;
    startX: number;
    startY: number;
    moved: boolean;
    ghost: HTMLElement | null;
  } | null = null;

  constructor(root: HTMLElement, client: EngineClient) {
    this.root = root;
    this.client = client;
    this.root.innerHTML = BUILDER_MARKUP;

    this.gridEl = this.query<HTMLElement>("#builder-grid");
    this.gridScroll = this.query<HTMLElement>("#builder-grid-scroll");
    this.presetsEl = this.query<HTMLElement>("#builder-presets");
    this.qubitsSelect = this.query<HTMLSelectElement>("#builder-qubits");
    this.noticeEl = this.query<HTMLElement>("#builder-notice");
    this.statusEl = this.query<HTMLElement>("#builder-status");
    this.addColButton = this.query<HTMLButtonElement>("#builder-add-col");
    this.undoButton = this.query<HTMLButtonElement>("#builder-undo");
    this.deleteButton = this.query<HTMLButtonElement>("#builder-delete");
    this.clearButton = this.query<HTMLButtonElement>("#builder-clear");
    this.paletteEl = this.query<HTMLElement>("#builder-palette");
    this.thetaInput = this.query<HTMLInputElement>("#builder-theta");
    this.thetaOutput = this.query<HTMLOutputElement>("#builder-theta-out");
    this.vizCard = this.query<HTMLElement>("#builder-viz-card");
    this.readoutEl = this.query<HTMLElement>("#builder-readout");
    this.barsEl = this.query<HTMLElement>("#builder-bars");
    this.shareButton = this.query<HTMLButtonElement>("#builder-share");
    this.shareStatus = this.query<HTMLElement>("#builder-share-status");
    this.shareInput = this.query<HTMLInputElement>("#builder-share-url");
    this.measureButton = this.query<HTMLButtonElement>("#builder-measure");
    this.measureStatus = this.query<HTMLElement>("#builder-measure-status");
    this.shotsEl = this.query<HTMLElement>("#builder-shots");

    this.populateQubitOptions();
    this.renderPresetButtons();
    this.bindEvents();
    window.addEventListener("hashchange", () => this.onHashChange());

    let initialCircuit: CircuitState | null = null;
    let linkError = "";
    try {
      initialCircuit = decodeShareHash(window.location.hash);
    } catch (error) {
      linkError = error instanceof Error ? error.message : String(error);
    }

    if (initialCircuit) {
      this.adoptCircuit(initialCircuit, false);
    } else {
      this.adoptCircuit(circuitFromPreset(PRESETS[0]), false);
      if (linkError) {
        this.showNotice(`Shared link ignored: ${linkError}. Showing the Superposition preset instead.`);
        this.clearShareHash();
      }
    }
    this.updateThetaDisplay();
    this.updateControls();
  }

  private query<T extends HTMLElement>(selector: string): T {
    const node = this.root.querySelector<T>(selector);
    if (!node) {
      throw new Error(`missing builder element: ${selector}`);
    }
    return node;
  }

  private onHashChange(): void {
    if (!window.location.hash.startsWith("#c=")) {
      return;
    }
    try {
      const circuit = decodeShareHash(window.location.hash);
      if (!circuit) {
        return;
      }
      this.adoptCircuit(circuit, true);
      this.statusEl.textContent = "Loaded the circuit from the shared link.";
    } catch (error) {
      this.showNotice(
        `Shared link ignored: ${
          error instanceof Error ? error.message : String(error)
        }. Keeping the current circuit.`,
      );
      this.clearShareHash();
    }
  }

  private populateQubitOptions(): void {
    clearChildren(this.qubitsSelect);
    for (let n = MIN_QUBITS; n <= MAX_QUBITS; n++) {
      const option = el("option", "", String(n));
      option.value = String(n);
      this.qubitsSelect.append(option);
    }
  }

  private renderPresetButtons(): void {
    clearChildren(this.presetsEl);
    for (const preset of PRESETS) {
      const presetButton = button(preset.name, "preset-btn");
      presetButton.dataset.preset = preset.id;
      presetButton.title = preset.summary;
      presetButton.addEventListener("click", () => {
        this.loadPreset(preset.id);
      });
      this.presetsEl.append(presetButton);
    }
  }

  private bindEvents(): void {
    this.qubitsSelect.addEventListener("change", () => this.changeQubitCount());
    this.addColButton.addEventListener("click", () => this.addColumn());
    this.undoButton.addEventListener("click", () => this.undo());
    this.deleteButton.addEventListener("click", () => this.deleteSelected());
    this.clearButton.addEventListener("click", () => this.clearCircuit());

    this.paletteEl.addEventListener("pointerdown", (event) => {
      const target = (event.target as Element | null)?.closest<HTMLButtonElement>(
        ".palette-btn",
      );
      if (!target || !this.paletteEl.contains(target)) {
        return;
      }
      const tool = target.dataset.tool as Tool | undefined;
      if (!tool) {
        return;
      }
      if (event.pointerType === "mouse" && event.button !== 0) {
        return;
      }
      event.preventDefault();
      target.focus({ preventScroll: true });
      this.setTool(tool);
      this.beginPaletteDrag(event, tool, target);
    });

    this.paletteEl.addEventListener("click", (event) => {
      const target = (event.target as Element | null)?.closest<HTMLButtonElement>(
        ".palette-btn",
      );
      if (!target || event.detail !== 0) {
        return;
      }
      const tool = target.dataset.tool as Tool | undefined;
      if (tool) {
        this.setTool(tool);
      }
    });

    window.addEventListener("pointermove", (event) => this.onPalettePointerMove(event));
    window.addEventListener("pointerup", (event) => this.onPalettePointerUp(event));
    window.addEventListener("pointercancel", (event) => this.onPalettePointerCancel(event));

    this.thetaInput.addEventListener("input", () => this.onThetaInput());
    this.shareButton.addEventListener("click", () => this.createShareLink());
    this.shareInput.addEventListener("focus", () => this.shareInput.select());
    this.measureButton.addEventListener("click", () => this.measure());

    window.addEventListener("keydown", (event) => this.onWindowKeyDown(event));
  }

  private isActive(): boolean {
    return !this.root.hidden && this.root.offsetParent !== null;
  }

  private setTool(tool: Tool): void {
    this.armedTool = tool;
    this.pendingControl = null;
    this.selectedOp = null;
    this.updatePalette();
    this.updateThetaDisplay();
    this.updateControls();
    this.updateHintForTool();
    this.renderGrid();
  }

  private updatePalette(): void {
    for (const paletteButton of this.paletteEl.querySelectorAll<HTMLButtonElement>(
      ".palette-btn",
    )) {
      const active = paletteButton.dataset.tool === this.armedTool;
      paletteButton.classList.toggle("active", active);
      paletteButton.setAttribute("aria-pressed", String(active));
    }
  }

  private updateHintForTool(): void {
    if (this.armedTool === "select") {
      this.statusEl.textContent = this.selectedOp
        ? `Selected ${this.describeOp(this.selectedOp)}. Delete or press Backspace to remove it.`
        : "Select mode: tap an occupied cell to inspect or delete its gate.";
    } else if (this.armedTool === "cx" || this.armedTool === "cz") {
      this.statusEl.textContent = this.pendingControl
        ? `Control at q${this.pendingControl.row}, step ${this.pendingControl.col + 1}. Choose a target in the same column.`
        : `Place ${this.armedTool === "cx" ? "CNOT" : "CZ"}: choose a control cell, then a target in the same column.`;
    } else {
      this.statusEl.textContent = `Place ${gateDisplayName(this.armedTool, this.theta)} on a cell. Drag from the palette or tap a cell.`;
    }
  }

  private beginPaletteDrag(
    event: PointerEvent,
    tool: Tool,
    source: HTMLButtonElement,
  ): void {
    this.cancelPaletteDrag();
    this.dragState = {
      pointerId: event.pointerId,
      tool,
      button: source,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      ghost: null,
    };
    source.classList.add("pressed");
  }

  private cancelPaletteDrag(): void {
    if (!this.dragState) {
      return;
    }
    this.dragState.button.classList.remove("pressed");
    this.dragState.ghost?.remove();
    this.dragState = null;
  }

  private onPalettePointerMove(event: PointerEvent): void {
    const drag = this.dragState;
    if (!drag || drag.pointerId !== event.pointerId || drag.tool === "select") {
      return;
    }
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 6) {
      return;
    }
    event.preventDefault();
    drag.moved = true;
    if (!drag.ghost) {
      const ghost = el(
        "div",
        "drag-ghost",
        drag.tool === "cx"
          ? "CNOT"
          : drag.tool === "cz"
            ? "CZ"
            : gateDisplayName(drag.tool, isRotationGate(drag.tool) ? this.theta : undefined),
      );
      document.body.append(ghost);
      drag.ghost = ghost;
      document.body.classList.add("dragging-gate");
    }
    drag.ghost.style.left = `${event.clientX + 14}px`;
    drag.ghost.style.top = `${event.clientY + 14}px`;
  }

  private onPalettePointerUp(event: PointerEvent): void {
    const drag = this.dragState;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    if (drag.moved) {
      const target = document.elementFromPoint(event.clientX, event.clientY);
      const cell = target?.closest<BuildCell>(".circuit-cell");
      this.cancelPaletteDrag();
      document.body.classList.remove("dragging-gate");
      if (cell && this.root.contains(cell)) {
        const row = Number(cell.dataset.row);
        const col = Number(cell.dataset.col);
        if (Number.isInteger(row) && Number.isInteger(col)) {
          this.onCellClick(row, col);
        }
      }
    } else {
      this.cancelPaletteDrag();
    }
  }

  private onPalettePointerCancel(event: PointerEvent): void {
    if (this.dragState?.pointerId === event.pointerId) {
      this.cancelPaletteDrag();
      document.body.classList.remove("dragging-gate");
    }
  }

  private onWindowKeyDown(event: KeyboardEvent): void {
    if (!this.isActive()) {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "SELECT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable)
    ) {
      return;
    }
    if (event.key === "Escape") {
      if (this.pendingControl) {
        this.pendingControl = null;
        this.renderGrid();
        this.updateHintForTool();
        event.preventDefault();
      } else if (this.selectedOp || this.armedTool !== "select") {
        this.setTool("select");
        event.preventDefault();
      }
    } else if (event.key === "Delete" || event.key === "Backspace") {
      if (this.selectedOp) {
        event.preventDefault();
        this.deleteSelected();
      }
    }
  }

  private circuit(): CircuitState {
    return {
      nQubits: this.nQubits,
      cols: this.cols,
      ops: cloneCircuit({ nQubits: this.nQubits, cols: this.cols, ops: this.ops }).ops,
    };
  }

  private pushUndo(): void {
    this.undoStack.push(
      cloneCircuit({ nQubits: this.nQubits, cols: this.cols, ops: this.ops }),
    );
    if (this.undoStack.length > 100) {
      this.undoStack.shift();
    }
  }

  private adoptCircuit(circuit: CircuitState, pushHistory: boolean): void {
    if (pushHistory) {
      this.pushUndo();
    }
    this.nQubits = clamp(circuit.nQubits, MIN_QUBITS, MAX_QUBITS);
    this.cols = clamp(circuit.cols, 8, MAX_COLS);
    this.ops = circuit.ops.map((op) => ({ ...op }) as CircuitOp);
    this.armedTool = "select";
    this.pendingControl = null;
    this.selectedOp = null;
    this.qubitsSelect.value = String(this.nQubits);
    this.clearNotice();
    this.clearReadout();
    this.renderAll();
    this.scheduleSimulation();
  }

  private loadPreset(id: string): void {
    const preset = PRESETS.find((item) => item.id === id);
    if (!preset) {
      return;
    }
    this.cancelPaletteDrag();
    this.adoptCircuit(circuitFromPreset(preset), true);
    this.clearShareHash();
    this.statusEl.textContent = `Loaded ${preset.name}. ${preset.summary}`;
  }

  private changeQubitCount(): void {
    const next = Number(this.qubitsSelect.value);
    if (!Number.isInteger(next) || next < MIN_QUBITS || next > MAX_QUBITS || next === this.nQubits) {
      return;
    }
    this.pushUndo();
    this.nQubits = next;
    this.ops = this.ops.filter((op) =>
      op.type === "1q"
        ? op.target < next
        : op.control < next && op.target < next,
    );
    this.pendingControl = null;
    this.selectedOp = null;
    this.armedTool = "select";
    this.clearNotice();
    this.clearReadout();
    this.clearShareHash();
    this.renderAll();
    this.scheduleSimulation();
  }

  private addColumn(): void {
    if (this.cols >= MAX_COLS) {
      this.showNotice(`The editor is limited to ${MAX_COLS} time steps.`);
      return;
    }
    this.pushUndo();
    this.cols += 1;
    this.clearNotice();
    this.clearShareHash();
    this.renderGrid();
    this.updateControls();
    this.updatePresetHighlight();
  }

  private undo(): void {
    const previous = this.undoStack.pop();
    if (!previous) {
      return;
    }
    this.nQubits = previous.nQubits;
    this.cols = previous.cols;
    this.ops = previous.ops.map((op) => ({ ...op }) as CircuitOp);
    this.qubitsSelect.value = String(this.nQubits);
    this.pendingControl = null;
    this.selectedOp = null;
    this.armedTool = "select";
    this.clearNotice();
    this.clearReadout();
    this.clearShareHash();
    this.renderAll();
    this.scheduleSimulation();
    this.statusEl.textContent = "Undid the last circuit change.";
  }

  private deleteSelected(): void {
    if (!this.selectedOp) {
      return;
    }
    const removed = this.selectedOp;
    this.pushUndo();
    this.ops = this.ops.filter((op) => op !== removed);
    this.selectedOp = null;
    this.armedTool = "select";
    this.clearNotice();
    this.clearReadout();
    this.clearShareHash();
    this.renderAll();
    this.scheduleSimulation();
    this.statusEl.textContent = `Deleted ${this.describeOp(removed)}.`;
  }

  private clearCircuit(): void {
    if (this.ops.length === 0) {
      return;
    }
    this.pushUndo();
    this.ops = [];
    this.selectedOp = null;
    this.pendingControl = null;
    this.armedTool = "select";
    this.clearNotice();
    this.clearReadout();
    this.clearShareHash();
    this.renderAll();
    this.scheduleSimulation();
    this.statusEl.textContent = "Cleared the circuit. Undo restores it.";
  }

  private onThetaInput(): void {
    const value = normalizeTheta(Number(this.thetaInput.value));
    this.theta = value;
    if (this.selectedOp) {
      if (this.selectedOp.type === "1q" && isRotationGate(this.selectedOp.gate)) {
        if (Math.abs((this.selectedOp.theta ?? 0) - value) > 1e-12) {
          this.pushUndo();
          const updated: CircuitOp = { ...this.selectedOp, theta: value };
          const index = this.ops.indexOf(this.selectedOp);
          if (index >= 0) {
            this.ops[index] = updated;
          }
          this.selectedOp = updated;
          this.clearNotice();
          this.clearShareHash();
          this.renderGrid();
          this.scheduleSimulation();
        }
      }
    }
    this.updateThetaDisplay();
  }

  private updateThetaDisplay(): void {
    const shown =
      this.selectedOp &&
      this.selectedOp.type === "1q" &&
      isRotationGate(this.selectedOp.gate)
        ? (this.selectedOp.theta ?? 0)
        : this.theta;
    this.thetaInput.value = String(Number(shown.toFixed(2)));
    this.thetaOutput.textContent = `${formatRadians(shown)} · ${((shown * 180) / Math.PI).toFixed(0)}°`;
    this.thetaInput.setAttribute("aria-valuetext", formatRadians(shown));
  }

  private cellKey(row: number, col: number): string {
    return `${row}:${col}`;
  }

  private onCellClick(row: number, col: number): void {
    if (this.armedTool === "select") {
      const op = findOpAt({ nQubits: this.nQubits, cols: this.cols, ops: this.ops }, row, col);
      this.selectedOp = op ?? null;
      this.pendingControl = null;
      if (op && op.type === "1q" && isRotationGate(op.gate)) {
        this.theta = op.theta ?? DEFAULT_THETA;
      }
      this.updateThetaDisplay();
      this.updateHintForTool();
      this.updateControls();
      this.renderGrid();
      return;
    }

    if (this.armedTool === "cx" || this.armedTool === "cz") {
      this.handleControlledPlacement(row, col);
      return;
    }

    this.placeSingleQubit(row, col, this.armedTool);
  }

  private handleControlledPlacement(row: number, col: number): void {
    if (!this.pendingControl) {
      this.pendingControl = { row, col };
      this.selectedOp = null;
      this.renderGrid();
      this.updateHintForTool();
      this.updateControls();
      return;
    }
    if (this.pendingControl.row === row && this.pendingControl.col === col) {
      this.pendingControl = null;
      this.renderGrid();
      this.updateHintForTool();
      return;
    }
    if (this.pendingControl.col !== col) {
      this.pendingControl = { row, col };
      this.renderGrid();
      this.updateHintForTool();
      return;
    }
    if (this.ops.length >= MAX_OPS) {
      this.showNotice(`The editor is limited to ${MAX_OPS} gates. Clear or delete a gate first.`);
      this.pendingControl = null;
      this.renderGrid();
      return;
    }

    const control = this.pendingControl.row;
    const target = row;
    const low = Math.min(control, target);
    const high = Math.max(control, target);
    this.pushUndo();
    this.ops = this.ops.filter(
      (op) =>
        !(
          op.col === col &&
          opRowRange(op)[0] <= high &&
          opRowRange(op)[1] >= low
        ),
    );
    const newOp: CircuitOp = {
      type: "controlled",
      gate: this.armedTool === "cx" ? "x" : "z",
      control,
      target,
      col,
    };
    this.ops.push(newOp);
    this.pendingControl = null;
    this.selectedOp = null;
    this.clearNotice();
    this.clearReadout();
    this.clearShareHash();
    this.renderAll();
    this.scheduleSimulation();
    this.statusEl.textContent = `Placed ${this.armedTool === "cx" ? "CNOT" : "CZ"} from q${control} to q${target} at step ${col + 1}.`;
  }

  private placeSingleQubit(row: number, col: number, gate: OneQGate): void {
    if (this.ops.length >= MAX_OPS) {
      this.showNotice(`The editor is limited to ${MAX_OPS} gates. Clear or delete a gate first.`);
      return;
    }
    this.pushUndo();
    this.ops = this.ops.filter(
      (op) => !(op.col === col && opRowRange(op)[0] <= row && opRowRange(op)[1] >= row),
    );
    const newOp: CircuitOp = isRotationGate(gate)
      ? { type: "1q", gate, target: row, col, theta: this.theta }
      : { type: "1q", gate, target: row, col };
    this.ops.push(newOp);
    this.pendingControl = null;
    this.selectedOp = null;
    this.clearNotice();
    this.clearReadout();
    this.clearShareHash();
    this.renderAll();
    this.scheduleSimulation();
    this.statusEl.textContent = `Placed ${gateDisplayName(gate, isRotationGate(gate) ? this.theta : undefined)} on q${row} at step ${col + 1}.`;
  }

  private renderAll(): void {
    this.renderGrid();
    this.updatePalette();
    this.updatePresetHighlight();
    this.updateControls();
  }

  private renderGrid(): void {
    clearChildren(this.gridEl);
    this.gridEl.style.setProperty("--cols", String(this.cols));

    const corner = el("div", "grid-head grid-corner");
    corner.innerHTML = "<span>Qubit</span><small>step →</small>";
    this.gridEl.append(corner);

    for (let col = 0; col < this.cols; col++) {
      this.gridEl.append(el("div", "grid-head grid-step", String(col + 1)));
    }

    const circuit: CircuitState = {
      nQubits: this.nQubits,
      cols: this.cols,
      ops: this.ops,
    };

    for (let row = 0; row < this.nQubits; row++) {
      const label = el("div", "grid-row-label");
      label.innerHTML = `<strong>q<sub>${row}</sub></strong><small>${row === 0 ? "LSB" : ""}</small>`;
      this.gridEl.append(label);

      for (let col = 0; col < this.cols; col++) {
        const cell = el("button", "circuit-cell") as BuildCell;
        cell.type = "button";
        cell.dataset.row = String(row);
        cell.dataset.col = String(col);
        const op = findOpAt(circuit, row, col);
        let labelText = `q${row}, step ${col + 1}, empty`;

        if (op) {
          cell.classList.add("occupied");
          if (op === this.selectedOp) {
            cell.classList.add("selected");
          }
          labelText = `q${row}, step ${col + 1}, ${this.describeOp(op)}`;

          if (op.type === "1q") {
            cell.classList.add("gate-" + op.gate);
            if (isRotationGate(op.gate)) {
              cell.classList.add("rotation");
            }
            const chip = el(
              "span",
              "gate-chip" + (isRotationGate(op.gate) ? " rotation" : ""),
              gateDisplayName(op.gate, op.theta),
            );
            cell.append(chip);
          } else {
            cell.classList.add("wire-span", "controlled-cell");
            const [low, high] = opRowRange(op);
            if (row === op.control) {
              cell.classList.add("control-cell");
              const dot = el("span", "control-dot");
              dot.textContent = "●";
              cell.append(dot);
            } else if (row === op.target) {
              cell.classList.add("target-cell", "gate-" + op.gate);
              const chip = el("span", "gate-chip target-chip", op.gate === "x" ? "X" : "Z");
              cell.append(chip);
            }
            if (row < low || row > high) {
              cell.classList.remove("wire-span");
            }
          }
        }

        if (
          this.pendingControl &&
          this.pendingControl.row === row &&
          this.pendingControl.col === col
        ) {
          cell.classList.add("pending-control");
          if (!op) {
            const dot = el("span", "control-dot pending-dot");
            dot.textContent = "●";
            cell.append(dot);
          }
        }

        cell.setAttribute("aria-label", labelText);
        cell.title = labelText;
        cell.addEventListener("click", () => this.onCellClick(row, col));
        this.gridEl.append(cell);
      }
    }
  }

  private describeOp(op: CircuitOp): string {
    if (op.type === "1q") {
      return `${gateDisplayName(op.gate, op.theta)} on q${op.target} at step ${op.col + 1}`;
    }
    return `${op.gate === "x" ? "CNOT" : "CZ"} control q${op.control}, target q${op.target} at step ${op.col + 1}`;
  }

  private updateControls(): void {
    this.undoButton.disabled = this.undoStack.length === 0;
    this.deleteButton.disabled = this.selectedOp === null;
    this.clearButton.disabled = this.ops.length === 0;
    this.addColButton.disabled = this.cols >= MAX_COLS;
    this.qubitsSelect.value = String(this.nQubits);
    this.measureButton.disabled =
      this.simBusy || this.measureBusy || this.lastAmplitudes === null;
    this.measureButton.textContent = this.measureBusy
      ? "Measuring…"
      : `Measure ${formatInteger(SHOTS)} shots`;
    this.vizCard.classList.toggle("busy", this.simBusy);
    this.vizCard.setAttribute("aria-busy", String(this.simBusy));
  }

  private updatePresetHighlight(): void {
    const match = matchingPreset({
      nQubits: this.nQubits,
      cols: this.cols,
      ops: this.ops,
    });
    for (const presetButton of this.presetsEl.querySelectorAll<HTMLButtonElement>(
      ".preset-btn",
    )) {
      const active = presetButton.dataset.preset === match?.id;
      presetButton.classList.toggle("active", active);
      presetButton.setAttribute("aria-pressed", String(active));
    }
  }

  private showNotice(message: string): void {
    this.noticeMessage = message;
    this.noticeEl.textContent = message;
    this.noticeEl.hidden = false;
  }

  private clearNotice(): void {
    this.noticeMessage = "";
    this.noticeEl.textContent = "";
    this.noticeEl.hidden = true;
  }

  private clearShareHash(): void {
    if (window.location.hash.startsWith("#c=")) {
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
    }
  }

  private scheduleSimulation(): void {
    const generation = ++this.simGeneration;
    this.measureGeneration += 1;
    this.simBusy = true;
    this.measureBusy = false;
    this.lastAmplitudes = null;
    this.lastProbabilities = null;
    this.clearShots();
    this.measureStatus.textContent = "No shots yet.";
    this.updateControls();
    this.statusEl.dataset.sim = "pending";

    const nQubits = this.nQubits;
    const ops = sortOpsByColumn(this.ops);
    void this.client
      .simulate({ engine: "optimized", nQubits, ops })
      .then((result) => {
        if (generation !== this.simGeneration) {
          return;
        }
        this.simBusy = false;
        this.lastAmplitudes = result.amplitudes;
        this.lastProbabilities = probabilitiesFromAmplitudes(result.amplitudes);
        this.lastBasisQubits = nQubits;
        this.lastEngine = result.engineUsed;
        this.vizCard.classList.remove("busy");
        this.renderBars();
        this.updateControls();
        this.statusEl.dataset.sim = "ready";
      })
      .catch((error: unknown) => {
        if (generation !== this.simGeneration) {
          return;
        }
        this.simBusy = false;
        this.lastAmplitudes = null;
        this.lastProbabilities = null;
        clearChildren(this.barsEl);
        this.barsEl.setAttribute("aria-busy", "false");
        this.readoutEl.textContent = "The circuit could not be simulated.";
        this.statusEl.dataset.sim = "error";
        this.statusEl.textContent = `Simulation error: ${
          error instanceof Error ? error.message : String(error)
        }`;
        this.updateControls();
      });
  }

  private renderBars(): void {
    const amps = this.lastAmplitudes;
    const probs = this.lastProbabilities;
    if (!amps || !probs) {
      return;
    }
    const n = this.lastBasisQubits;
    const dim = 1 << n;
    clearChildren(this.barsEl);
    this.lastReadoutIndex = null;
    this.readoutEl.textContent =
      "Hover or tap a probability bar to read its phase as text.";
    this.readoutEl.style.removeProperty("--readout-color");
    this.barsEl.setAttribute(
      "aria-label",
      `Measurement probabilities for ${dim} basis states`,
    );

    const dense = n > 4;
    this.barsEl.classList.toggle("dense", dense);
    const tickStep = n <= 4 ? 1 : n === 5 ? 4 : n === 6 ? 8 : 16;
    this.barsEl.style.setProperty("--bar-width", dense ? "26px" : "38px");

    const fragment = document.createDocumentFragment();
    for (let index = 0; index < dim; index++) {
      const re = amps[2 * index];
      const im = amps[2 * index + 1];
      const probability = probs[index];
      const phase = phaseAngle(re, im);
      const bar = el("button", "prob-bar");
      bar.type = "button";
      bar.dataset.index = String(index);
      if (probability <= 1e-15) {
        bar.classList.add("zero");
        bar.style.setProperty("--bar-color", "hsl(220 12% 32%)");
      } else {
        bar.style.setProperty("--bar-color", phaseColor(phase));
      }
      bar.style.setProperty(
        "--bar-height",
        probability <= 0 ? "0%" : `${Math.max(0.7, probability * 100)}%`,
      );
      bar.setAttribute(
        "aria-label",
        `${ketLabel(index, n)}: probability ${formatProbability(probability)}, phase ${formatPhaseRadians(phase)}, ${formatPhaseDegrees(phase)}`,
      );

      const track = el("span", "prob-track");
      const fill = el("span", "prob-fill");
      track.append(fill);

      const label = el("span", "prob-label");
      if (index % tickStep === 0) {
        label.textContent = n <= 4 ? basisLabel(index, n) : index.toString();
      } else {
        label.innerHTML = "&nbsp;";
      }

      bar.append(track, label);
      bar.addEventListener("pointerenter", () => this.showReadout(index));
      bar.addEventListener("focus", () => this.showReadout(index));
      bar.addEventListener("click", () => this.showReadout(index));
      fragment.append(bar);
    }
    this.barsEl.append(fragment);
    this.barsEl.setAttribute("aria-busy", "false");
    this.barsEl.scrollLeft = 0;
  }

  private showReadout(index: number): void {
    const amps = this.lastAmplitudes;
    const probs = this.lastProbabilities;
    if (!amps || !probs || index < 0 || index >= probs.length) {
      return;
    }
    if (this.lastReadoutIndex !== null) {
      const previous = this.barsEl.querySelector<HTMLElement>(
        `.prob-bar[data-index="${this.lastReadoutIndex}"]`,
      );
      previous?.classList.remove("active");
    }
    const bar = this.barsEl.querySelector<HTMLElement>(
      `.prob-bar[data-index="${index}"]`,
    );
    bar?.classList.add("active");
    this.lastReadoutIndex = index;

    const re = amps[2 * index];
    const im = amps[2 * index + 1];
    const phase = phaseAngle(re, im);
    const n = this.lastBasisQubits;
    this.readoutEl.style.setProperty("--readout-color", phaseColor(phase));
    this.readoutEl.textContent = `${ketLabel(index, n)} · p = ${formatProbability(probs[index])} (${(probs[index] * 100).toFixed(3)}%) · phase = ${formatPhaseRadians(phase)} (${formatPhaseDegrees(phase)}) · amplitude = ${re.toFixed(4)} ${im >= 0 ? "+" : "−"} ${Math.abs(im).toFixed(4)}i`;
  }

  private clearReadout(): void {
    this.lastReadoutIndex = null;
    this.readoutEl.textContent =
      "Hover or tap a probability bar to read its phase as text.";
    this.readoutEl.style.removeProperty("--readout-color");
  }

  private createShareLink(): void {
    try {
      const hash = shareHash({
        nQubits: this.nQubits,
        cols: this.cols,
        ops: this.ops,
      });
      const url = `${window.location.origin}${window.location.pathname}${window.location.search}${hash}`;
      window.history.replaceState(null, "", hash);
      this.shareInput.value = url;
      this.shareInput.hidden = false;
      this.shareStatus.textContent = "Link created and placed in the address bar.";
      if (navigator.clipboard && navigator.clipboard.writeText) {
        void navigator.clipboard
          .writeText(url)
          .then(() => {
            this.shareStatus.textContent = "Link copied to the clipboard and placed in the address bar.";
          })
          .catch(() => {
            this.shareStatus.textContent = "Link ready below. Select it and copy.";
          });
      }
    } catch (error) {
      this.shareStatus.textContent = `Could not create a link: ${
        error instanceof Error ? error.message : String(error)
      }`;
    }
  }

  private measure(): void {
    if (
      this.simBusy ||
      this.measureBusy ||
      this.lastAmplitudes === null
    ) {
      return;
    }
    const generation = ++this.measureGeneration;
    const simGeneration = this.simGeneration;
    this.measureBusy = true;
    this.measureStatus.textContent = "Sampling 1,000 shots in the WASM worker…";
    clearChildren(this.shotsEl);
    this.shotsEl.hidden = true;
    this.updateControls();

    void this.client
      .measure({
        engine: "optimized",
        nQubits: this.nQubits,
        ops: sortOpsByColumn(this.ops),
        shots: SHOTS,
      })
      .then((result) => {
        if (generation !== this.measureGeneration || simGeneration !== this.simGeneration) {
          return;
        }
        this.measureBusy = false;
        this.renderShots(result.counts, result.total, result.engineUsed);
        this.updateControls();
      })
      .catch((error: unknown) => {
        if (generation !== this.measureGeneration) {
          return;
        }
        this.measureBusy = false;
        this.measureStatus.textContent = `Measurement failed: ${
          error instanceof Error ? error.message : String(error)
        }`;
        this.updateControls();
      });
  }

  private renderShots(counts: Uint32Array, total: number, engineUsed: string): void {
    clearChildren(this.shotsEl);
    const n = this.lastBasisQubits;
    const outcomes: Array<{ index: number; count: number }> = [];
    for (let index = 0; index < counts.length; index++) {
      if (counts[index] > 0) {
        outcomes.push({ index, count: counts[index] });
      }
    }
    outcomes.sort((a, b) => b.count - a.count || a.index - b.index);
    const maxCount = outcomes.length > 0 ? outcomes[0].count : 1;

    const summary = el(
      "p",
      "shot-summary",
      `${formatInteger(total)} shots · ${outcomes.length} distinct outcome${outcomes.length === 1 ? "" : "s"} · engine: ${engineUsed}`,
    );
    this.shotsEl.append(summary);

    for (const outcome of outcomes) {
      const row = el("div", "shot-row");
      row.dataset.count = String(outcome.count);
      const ket = el("span", "shot-ket", ketLabel(outcome.index, n));
      const track = el("span", "shot-track");
      const fill = el("span", "shot-fill");
      fill.style.width = `${(outcome.count / maxCount) * 100}%`;
      track.append(fill);
      const count = el(
        "span",
        "shot-count",
        `${formatInteger(outcome.count)} · ${((outcome.count / total) * 100).toFixed(1)}%`,
      );
      row.append(ket, track, count);
      this.shotsEl.append(row);
    }
    this.shotsEl.hidden = false;
    this.shotsEl.dataset.totalShots = String(total);
    this.measureStatus.textContent = `Measured ${formatInteger(total)} shots. Counts are random on every run.`;
  }

  private clearShots(): void {
    clearChildren(this.shotsEl);
    this.shotsEl.hidden = true;
    this.shotsEl.removeAttribute("data-total-shots");
  }
}
