import type {
  EnginePreference,
  MeasureResult,
  RaceRequest,
  RaceResult,
  RequestPayload,
  SimulateResult,
  WorkerResponse,
} from "./protocol";
import type { EngineOp } from "../lib/circuit";

interface Pending {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
}

export class EngineClient {
  private readonly worker: Worker;
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;
  private disposed = false;

  constructor() {
    this.worker = new Worker(new URL("./engine.worker.ts", import.meta.url), {
      type: "module",
    });
    this.worker.addEventListener("message", this.handleMessage);
    this.worker.addEventListener("error", this.handleWorkerError);
    const wasmBase = new URL("wasm/", document.baseURI).href;
    this.worker.postMessage({ type: "init", wasmBase });
  }

  private handleMessage = (event: MessageEvent<WorkerResponse>) => {
    const response = event.data;
    const entry = this.pending.get(response.id);
    if (!entry) {
      return;
    }
    this.pending.delete(response.id);
    if (response.ok) {
      entry.resolve(response.result);
    } else {
      entry.reject(new Error(response.error));
    }
  };

  private handleWorkerError = (event: ErrorEvent) => {
    const error = new Error(event.message || "engine worker failed");
    for (const entry of this.pending.values()) {
      entry.reject(error);
    }
    this.pending.clear();
  };

  private request<T>(payload: RequestPayload): Promise<T> {
    if (this.disposed) {
      return Promise.reject(new Error("engine client has been disposed"));
    }
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
      });
      this.worker.postMessage({ ...payload, id });
    });
  }

  simulate(params: {
    engine?: EnginePreference;
    nQubits: number;
    ops: EngineOp[];
    captureAt?: number[];
  }): Promise<SimulateResult> {
    return this.request<SimulateResult>({ type: "simulate", ...params });
  }

  measure(params: {
    engine?: EnginePreference;
    nQubits: number;
    ops: EngineOp[];
    shots: number;
  }): Promise<MeasureResult> {
    return this.request<MeasureResult>({ type: "measure", ...params });
  }

  race(
    params: Omit<RaceRequest, "id" | "type">,
  ): Promise<RaceResult> {
    return this.request<RaceResult>({ type: "race", ...params });
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.worker.terminate();
    for (const entry of this.pending.values()) {
      entry.reject(new Error("engine client disposed"));
    }
    this.pending.clear();
  }
}
