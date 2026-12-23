#!/usr/bin/env python3
"""Verify every editor preset against Qiskit for both C engines."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

from qiskit import QuantumCircuit
from qiskit.circuit.library import (
    CXGate,
    CZGate,
    HGate,
    RXGate,
    RYGate,
    RZGate,
    SGate,
    TGate,
    XGate,
    YGate,
    ZGate,
)
from qiskit.quantum_info import Statevector

TOLERANCE = 1e-10

GATES = {
    "h": HGate,
    "x": XGate,
    "y": YGate,
    "z": ZGate,
    "s": SGate,
    "t": TGate,
    "rx": RXGate,
    "ry": RYGate,
    "rz": RZGate,
}


def build_preset(preset):
    qc = QuantumCircuit(preset["nQubits"])
    for op in sorted(preset["ops"], key=lambda item: item["col"]):
        if op["type"] == "1q":
            gate = GATES[op["gate"]]()
            if op["gate"] in ("rx", "ry", "rz"):
                gate = GATES[op["gate"]](op.get("theta", 0.0))
            qc.append(gate, [op["target"]])
        elif op["type"] == "controlled":
            gate = CXGate() if op["gate"] == "x" else CZGate()
            qc.append(gate, [op["control"], op["target"]])
        else:
            raise ValueError(f"unknown op type: {op['type']}")
    return Statevector.from_instruction(qc).data


def protocol(presets):
    lines = []
    for preset in presets:
        lines.append(f"BEGIN {preset['nQubits']}")
        for op in sorted(preset["ops"], key=lambda item: item["col"]):
            if op["type"] == "1q":
                lines.append(
                    f"GATE {op['gate']} {op['target']} {op.get('theta', 0.0):.17g}"
                )
            else:
                lines.append(
                    f"CONTROLLED {op['gate']} {op['control']} {op['target']} 0"
                )
        lines.append("END")
    return "\n".join(lines) + "\n"


def parse_states(output):
    lines = output.splitlines()
    states = []
    index = 0
    while index < len(lines):
        header = lines[index]
        if not header.startswith("STATE "):
            raise ValueError(f"unexpected runner output: {header!r}")
        dim = int(header.split()[1])
        index += 1
        state = []
        for _ in range(dim):
            re_s, im_s = lines[index].split()
            state.append(complex(float(re_s), float(im_s)))
            index += 1
        if lines[index] != "END":
            raise ValueError("missing END")
        index += 1
        states.append(state)
    return states


def main() -> int:
    root = Path(__file__).resolve().parents[2]
    manifest = json.loads((root / "web/src/presets.json").read_text())
    presets = manifest["presets"]
    expected = [build_preset(preset) for preset in presets]
    input_text = protocol(presets)

    ok = True
    for engine in ("baseline", "optimized"):
        exe = root / "build" / f"qsim-ref-{engine}"
        if not exe.exists():
            print(f"missing runner {exe}; run make reference-build first", file=sys.stderr)
            return 2
        proc = subprocess.run(
            [str(exe)],
            input=input_text,
            text=True,
            capture_output=True,
            check=False,
        )
        if proc.returncode != 0:
            print(f"{exe}: runner failed\n{proc.stderr}", file=sys.stderr)
            return 1
        actual = parse_states(proc.stdout)
        if len(actual) != len(presets):
            print(f"{exe}: expected {len(presets)} states, got {len(actual)}", file=sys.stderr)
            return 1
        max_error = 0.0
        for preset, want, got in zip(presets, expected, actual):
            if len(want) != len(got):
                print(f"{exe}: wrong dimension for preset {preset['id']}", file=sys.stderr)
                ok = False
                continue
            max_error = max(
                max_error,
                *(abs(a - b) for a, b in zip(got, want)),
            )
        passed = max_error <= TOLERANCE
        ok = ok and passed
        names = ", ".join(preset["id"] for preset in presets)
        print(
            f"{exe}: {len(presets)} presets ({names}), "
            f"max |error| = {max_error:.3e}, tolerance = {TOLERANCE:.0e}: "
            f"{'PASS' if passed else 'FAIL'}"
        )
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
