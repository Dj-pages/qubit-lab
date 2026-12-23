import type { EngineOp } from "../lib/circuit";

export type EnginePreference = "baseline" | "optimized";

export interface InitMessage {
  type: "init";
  wasmBase: string;
}

export interface SimulateRequest {
  id: number;
  type: "simulate";
  engine?: EnginePreference;
  nQubits: number;
  ops: EngineOp[];
  captureAt?: number[];
}

export interface MeasureRequest {
  id: number;
  type: "measure";
  engine?: EnginePreference;
  nQubits: number;
  ops: EngineOp[];
  shots: number;
}

export interface RaceRequest {
  id: number;
  type: "race";
  nQubits: number;
  depth: number;
  reps: number;
  seed: number;
  runs: number;
}

export type WorkerRequest =
  | InitMessage
  | SimulateRequest
  | MeasureRequest
  | RaceRequest;

export interface SimulateResult {
  engineUsed: string;
  amplitudes: Float64Array;
  snapshots: Float64Array[];
}

export interface MeasureResult {
  engineUsed: string;
  counts: Uint32Array;
  total: number;
  shots: number;
}

export interface EngineTiming {
  runs: number[];
  median: number;
  checksum: number;
}

export interface RaceConfig {
  nQubits: number;
  depth: number;
  reps: number;
  repeatCount: number;
  seed: number;
  runs: number;
}

export interface RaceResult {
  optimizedEngine: string;
  baseline: EngineTiming;
  optimized: EngineTiming;
  config: RaceConfig;
}

export type WorkerResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };

export type RequestPayload =
  | Omit<SimulateRequest, "id">
  | Omit<MeasureRequest, "id">
  | Omit<RaceRequest, "id">;
