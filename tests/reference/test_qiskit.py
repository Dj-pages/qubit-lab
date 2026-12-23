#!/usr/bin/env python3
"""Compare the C engine with Qiskit on 500 seeded random circuits."""

from __future__ import annotations

import argparse
import math
import random
import subprocess
import sys
from collections import Counter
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

SEED = 20261223
NUM_CIRCUITS = 500
MAX_QUBITS = 10
TOLERANCE = 1e-10

ONE_QUBIT_GATES = ("h", "x", "y", "z", "s", "t", "rx", "ry", "rz")
TWO_QUBIT_GATES = ("cx", "cz")


def qiskit_gate(name: str, theta: float):
    if name == "h":
        return HGate()
    if name == "x":
        return XGate()
    if name == "y":
        return YGate()
    if name == "z":
        return ZGate()
    if name == "s":
        return SGate()
    if name == "t":
        return TGate()
    if name == "rx":
        return RXGate(theta)
    if name == "ry":
        return RYGate(theta)
    if name == "rz":
        return RZGate(theta)
    if name == "cx":
        return None
    if name == "cz":
        return None
    raise ValueError(name)


def generate_circuits():
    rng = random.Random(SEED)
    circuits = []
    coverage: Counter[str] = Counter()

    for _ in range(NUM_CIRCUITS):
        n = rng.randint(1, MAX_QUBITS)
        num_ops = rng.randint(1, 6 * n + 8)
        ops = []
        qc = QuantumCircuit(n)

        for _ in range(num_ops):
            if n >= 2 and rng.random() < 0.28:
                name = rng.choice(TWO_QUBIT_GATES)
                control = rng.randrange(n)
                target = rng.randrange(n - 1)
                if target >= control:
                    target += 1
                ops.append((name, control, target, 0.0))
                if name == "cx":
                    qc.append(CXGate(), [control, target])
                else:
                    qc.append(CZGate(), [control, target])
            else:
                name = rng.choice(ONE_QUBIT_GATES)
                target = rng.randrange(n)
                theta = (
                    rng.uniform(-2.0 * math.pi, 2.0 * math.pi)
                    if name in ("rx", "ry", "rz")
                    else 0.0
                )
                ops.append((name, target, None, theta))
                qc.append(qiskit_gate(name, theta), [target])
            coverage[name] += 1

        state = Statevector.from_instruction(qc).data
        circuits.append((n, ops, state))

    return circuits, coverage


def protocol_for(circuits) -> str:
    lines = []
    for n, ops, _ in circuits:
        lines.append(f"BEGIN {n}")
        for name, a, b, theta in ops:
            if b is None:
                lines.append(f"GATE {name} {a} {theta:.17g}")
            elif name == "cx":
                lines.append(f"CONTROLLED x {a} {b} 0")
            elif name == "cz":
                lines.append(f"CONTROLLED z {a} {b} 0")
            else:
                raise ValueError(name)
        lines.append("END")
    return "\n".join(lines) + "\n"


def parse_states(stdout: str):
    lines = stdout.splitlines()
    states = []
    i = 0
    while i < len(lines):
        header = lines[i]
        if not header.startswith("STATE "):
            raise ValueError(f"unexpected runner output: {header!r}")
        dim = int(header.split()[1])
        i += 1
        state = []
        for _ in range(dim):
            re_s, im_s = lines[i].split()
            state.append(complex(float(re_s), float(im_s)))
            i += 1
        if lines[i] != "END":
            raise ValueError("missing END in runner output")
        i += 1
        states.append(state)
    return states


def compare(exe: Path, circuits, coverage: Counter[str]) -> bool:
    proc = subprocess.run(
        [str(exe)],
        input=protocol_for(circuits),
        text=True,
        capture_output=True,
        check=False,
    )
    if proc.returncode != 0:
        print(f"{exe}: runner failed ({proc.returncode})\n{proc.stderr}",
              file=sys.stderr)
        return False

    states = parse_states(proc.stdout)
    if len(states) != len(circuits):
        print(f"{exe}: expected {len(circuits)} states, got {len(states)}",
              file=sys.stderr)
        return False

    max_error = 0.0
    worst = None
    failed = 0
    for index, ((n, _, expected), actual) in enumerate(zip(circuits, states)):
        if len(actual) != len(expected):
            print(f"{exe}: circuit {index} has wrong dimension", file=sys.stderr)
            return False
        for basis, (got, want) in enumerate(zip(actual, expected)):
            error = abs(got - want)
            if error > max_error:
                max_error = error
                worst = (index, n, basis, got, want)
            if error > TOLERANCE:
                failed += 1

    print(
        f"{exe}: {len(circuits)} circuits, max |error| = {max_error:.3e}, "
        f"tolerance = {TOLERANCE:.0e}, gate coverage = "
        f"{', '.join(f'{k}:{v}' for k, v in sorted(coverage.items()))}"
    )
    if failed or max_error > TOLERANCE:
        print(
            f"FAIL: {failed} amplitudes out of tolerance; worst {worst}",
            file=sys.stderr,
        )
        return False
    print(f"{exe}: PASS")
    return True


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--engine", choices=("baseline", "optimized", "both"), default="baseline"
    )
    args = parser.parse_args()

    root = Path(__file__).resolve().parents[2]
    engines = ["baseline", "optimized"] if args.engine == "both" else [args.engine]
    exes = [root / "build" / f"qsim-ref-{engine}" for engine in engines]

    for exe in exes:
        if not exe.exists():
            print(f"missing runner {exe}; run make reference-build first",
                  file=sys.stderr)
            return 2

    print(f"Qiskit comparison: seed={SEED}, circuits={NUM_CIRCUITS}, "
          f"qubits=1..{MAX_QUBITS}")
    circuits, coverage = generate_circuits()
    ok = True
    for exe in exes:
        ok = compare(exe, circuits, coverage) and ok
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
