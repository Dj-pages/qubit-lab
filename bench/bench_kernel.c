#include "qsim.h"
#include "gates_internal.h"

#include <math.h>
#include <stdlib.h>

/*
 * Deterministic mixed workload shared by the browser race and benchmark
 * scripts. Each layer applies three consecutive single-qubit gates on the
 * same target (H, RZ, H) followed by one controlled gate. That gives the
 * fusion optimisation real work to remove while still exercising controlled
 * gates and the general state update path.
 *
 * Returns a finite checksum of the final state, or -1.0 for invalid arguments
 * or engine errors. The checksum is only used to keep the work observable.
 */
double qsim_bench_run(int n, int depth, int reps, unsigned int seed) {
    if (n < QSIM_MIN_QUBITS || n > QSIM_MAX_QUBITS || depth < 1 || reps < 1) {
        return -1.0;
    }

    qsim_t *s = qsim_create(n);
    if (s == NULL) {
        return -1.0;
    }

    double h[8], x[8], z[8];
    qsim_fill_gate_matrix(h, QSIM_GATE_H, 0.0);
    qsim_fill_gate_matrix(x, QSIM_GATE_X, 0.0);
    qsim_fill_gate_matrix(z, QSIM_GATE_Z, 0.0);

    int *targets = (int *)malloc((size_t)depth * sizeof(int));
    int *controls = (int *)malloc((size_t)depth * sizeof(int));
    double *rz = (double *)malloc((size_t)depth * 8 * sizeof(double));
    if (targets == NULL || controls == NULL || rz == NULL) {
        free(targets);
        free(controls);
        free(rz);
        qsim_destroy(s);
        return -1.0;
    }

    for (int layer = 0; layer < depth; layer++) {
        const int target = (int)(((unsigned int)(layer * 7) + seed) %
                                 (unsigned int)n);
        const double theta =
            0.37 * (double)(layer + 1) + 0.11 * (double)(seed & 255u);
        targets[layer] = target;
        if (n > 1) {
            controls[layer] =
                (target + 1 + (int)(((unsigned int)layer + seed) %
                                    (unsigned int)(n - 1))) %
                n;
        } else {
            controls[layer] = 0;
        }
        qsim_fill_gate_matrix(&rz[(size_t)layer * 8], QSIM_GATE_RZ, theta);
    }

    int status = QSIM_OK;
    for (int rep = 0; rep < reps && status == QSIM_OK; rep++) {
        qsim_reset(s);
        for (int layer = 0; layer < depth; layer++) {
            const int target = targets[layer];
            status = qsim_apply_1q(s, target, h);
            if (status == QSIM_OK) {
                status = qsim_apply_1q(s, target, &rz[(size_t)layer * 8]);
            }
            if (status == QSIM_OK) {
                status = qsim_apply_1q(s, target, h);
            }
            if (status == QSIM_OK && n > 1) {
                status = qsim_apply_controlled(
                    s, controls[layer], target, (layer & 1) ? z : x);
            }
            if (status != QSIM_OK) {
                break;
            }
        }
    }

    double checksum = -1.0;
    if (status == QSIM_OK) {
        const size_t dim = (size_t)1 << n;
        const double *amps = qsim_state(s);
        checksum = 0.0;
        for (size_t i = 0; i < dim; i++) {
            const double re = amps[2 * i];
            const double im = amps[2 * i + 1];
            checksum += (re * re + im * im) * (double)((i % 251u) + 1u);
        }
        if (!isfinite(checksum)) {
            checksum = -1.0;
        }
    }

    free(targets);
    free(controls);
    free(rz);
    qsim_destroy(s);
    return checksum;
}
