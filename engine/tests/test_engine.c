#include "qsim.h"
#include "gates_internal.h"

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int failures = 0;

#define CHECK(cond, msg)                                                     \
    do {                                                                     \
        if (!(cond)) {                                                       \
            fprintf(stderr, "FAIL %s:%d: %s\n", __FILE__, __LINE__, (msg)); \
            failures++;                                                      \
        }                                                                    \
    } while (0)

static int near(double a, double b, double tol) {
    return fabs(a - b) <= tol;
}

static void expect_amp(const qsim_t *s, size_t i, double re, double im,
                       double tol) {
    const double *v = qsim_state(s);
    CHECK(v != NULL, "state pointer");
    if (v == NULL) {
        return;
    }
    if (!near(v[2 * i], re, tol) || !near(v[2 * i + 1], im, tol)) {
        fprintf(stderr,
                "FAIL amp[%zu] got (%0.15g, %0.15g), expected (%0.15g, %0.15g)\n",
                i, v[2 * i], v[2 * i + 1], re, im);
        failures++;
    }
}

static int gate(qsim_t *s, qsim_gate_kind kind, int target, double theta) {
    double m[8];
    if (!qsim_fill_gate_matrix(m, kind, theta)) {
        return QSIM_ERR_INVALID_ARGUMENT;
    }
    return qsim_apply_1q(s, target, m);
}

static int controlled_gate(qsim_t *s, int control, int target,
                           qsim_gate_kind kind, double theta) {
    double m[8];
    if (!qsim_fill_gate_matrix(m, kind, theta)) {
        return QSIM_ERR_INVALID_ARGUMENT;
    }
    return qsim_apply_controlled(s, control, target, m);
}

static void test_create_reset(void) {
    CHECK(qsim_create(0) == NULL, "0 qubits must fail");
    CHECK(qsim_create(-1) == NULL, "negative qubits must fail");
    CHECK(qsim_create(21) == NULL, "21 qubits must fail");

    for (int n = 1; n <= QSIM_MAX_QUBITS; n++) {
        qsim_t *s = qsim_create(n);
        CHECK(s != NULL, "create valid qubit count");
        if (s != NULL) {
            size_t dim = (size_t)1 << n;
            expect_amp(s, 0, 1.0, 0.0, 1e-15);
            expect_amp(s, dim - 1, 0.0, 0.0, 1e-15);
            qsim_destroy(s);
        }
    }

    qsim_t *s = qsim_create(2);
    CHECK(s != NULL, "create 2 qubits");
    if (s != NULL) {
        CHECK(gate(s, QSIM_GATE_X, 1, 0.0) == QSIM_OK, "X on reset setup");
        qsim_reset(s);
        expect_amp(s, 0, 1.0, 0.0, 1e-15);
        expect_amp(s, 2, 0.0, 0.0, 1e-15);
        qsim_destroy(s);
    }
    qsim_destroy(NULL);
    qsim_reset(NULL);
}

static void test_single_qubit_gates(void) {
    const double r = sqrt(0.5);
    qsim_t *s = qsim_create(1);
    CHECK(s != NULL, "create single qubit");
    if (s == NULL) {
        return;
    }

    CHECK(gate(s, QSIM_GATE_H, 0, 0.0) == QSIM_OK, "H applies");
    expect_amp(s, 0, r, 0.0, 1e-14);
    expect_amp(s, 1, r, 0.0, 1e-14);
    CHECK(gate(s, QSIM_GATE_H, 0, 0.0) == QSIM_OK, "H twice applies");
    expect_amp(s, 0, 1.0, 0.0, 1e-14);
    expect_amp(s, 1, 0.0, 0.0, 1e-14);

    qsim_reset(s);
    CHECK(gate(s, QSIM_GATE_X, 0, 0.0) == QSIM_OK, "X applies");
    expect_amp(s, 1, 1.0, 0.0, 1e-15);

    qsim_reset(s);
    CHECK(gate(s, QSIM_GATE_Y, 0, 0.0) == QSIM_OK, "Y applies");
    expect_amp(s, 1, 0.0, 1.0, 1e-15);

    qsim_reset(s);
    CHECK(gate(s, QSIM_GATE_H, 0, 0.0) == QSIM_OK, "H before Z");
    CHECK(gate(s, QSIM_GATE_Z, 0, 0.0) == QSIM_OK, "Z applies");
    expect_amp(s, 0, r, 0.0, 1e-14);
    expect_amp(s, 1, -r, 0.0, 1e-14);

    qsim_reset(s);
    CHECK(gate(s, QSIM_GATE_H, 0, 0.0) == QSIM_OK, "H before S");
    CHECK(gate(s, QSIM_GATE_S, 0, 0.0) == QSIM_OK, "S applies");
    expect_amp(s, 0, r, 0.0, 1e-14);
    expect_amp(s, 1, 0.0, r, 1e-14);

    qsim_reset(s);
    CHECK(gate(s, QSIM_GATE_H, 0, 0.0) == QSIM_OK, "H before T");
    CHECK(gate(s, QSIM_GATE_T, 0, 0.0) == QSIM_OK, "T applies");
    expect_amp(s, 0, r, 0.0, 1e-14);
    expect_amp(s, 1, r * r, r * r, 1e-14);

    qsim_reset(s);
    CHECK(gate(s, QSIM_GATE_RX, 0, QSIM_PI) == QSIM_OK, "RX applies");
    expect_amp(s, 1, 0.0, -1.0, 1e-14);

    qsim_reset(s);
    CHECK(gate(s, QSIM_GATE_RY, 0, QSIM_PI / 2.0) == QSIM_OK, "RY applies");
    expect_amp(s, 0, r, 0.0, 1e-14);
    expect_amp(s, 1, r, 0.0, 1e-14);

    qsim_reset(s);
    CHECK(gate(s, QSIM_GATE_H, 0, 0.0) == QSIM_OK, "H before RZ");
    CHECK(gate(s, QSIM_GATE_RZ, 0, QSIM_PI / 2.0) == QSIM_OK, "RZ applies");
    expect_amp(s, 0, r * r, -r * r, 1e-14);
    expect_amp(s, 1, r * r, r * r, 1e-14);

    qsim_destroy(s);
}

static void test_two_qubit_gates(void) {
    const double r = sqrt(0.5);

    qsim_t *s = qsim_create(2);
    CHECK(s != NULL, "create two qubits");
    if (s == NULL) {
        return;
    }

    CHECK(gate(s, QSIM_GATE_X, 0, 0.0) == QSIM_OK, "X on qubit 0");
    expect_amp(s, 1, 1.0, 0.0, 1e-15);
    CHECK(controlled_gate(s, 0, 1, QSIM_GATE_X, 0.0) == QSIM_OK, "CNOT 0->1");
    expect_amp(s, 3, 1.0, 0.0, 1e-15);
    expect_amp(s, 1, 0.0, 0.0, 1e-15);

    qsim_reset(s);
    CHECK(gate(s, QSIM_GATE_X, 1, 0.0) == QSIM_OK, "X on qubit 1");
    CHECK(controlled_gate(s, 0, 1, QSIM_GATE_X, 0.0) == QSIM_OK,
          "CNOT with control 0");
    expect_amp(s, 2, 1.0, 0.0, 1e-15);
    CHECK(controlled_gate(s, 1, 0, QSIM_GATE_X, 0.0) == QSIM_OK,
          "CNOT 1->0");
    expect_amp(s, 3, 1.0, 0.0, 1e-15);

    qsim_reset(s);
    CHECK(gate(s, QSIM_GATE_H, 0, 0.0) == QSIM_OK, "H 0");
    CHECK(gate(s, QSIM_GATE_H, 1, 0.0) == QSIM_OK, "H 1");
    CHECK(controlled_gate(s, 0, 1, QSIM_GATE_Z, 0.0) == QSIM_OK, "CZ");
    expect_amp(s, 0, 0.5, 0.0, 1e-14);
    expect_amp(s, 1, 0.5, 0.0, 1e-14);
    expect_amp(s, 2, 0.5, 0.0, 1e-14);
    expect_amp(s, 3, -0.5, 0.0, 1e-14);

    double probs[4];
    qsim_probabilities(s, probs);
    for (int i = 0; i < 4; i++) {
        CHECK(near(probs[i], 0.25, 1e-14), "CZ probability remains 1/4");
    }
    CHECK(near(probs[0] + probs[1] + probs[2] + probs[3], 1.0, 1e-14),
          "probabilities sum to one");
    (void)r;

    qsim_destroy(s);
}

static void test_phase_flip_and_sampling(void) {
    qsim_t *s = qsim_create(2);
    CHECK(s != NULL, "create sampling state");
    if (s == NULL) {
        return;
    }

    CHECK(gate(s, QSIM_GATE_H, 0, 0.0) == QSIM_OK, "H 0");
    CHECK(gate(s, QSIM_GATE_H, 1, 0.0) == QSIM_OK, "H 1");
    CHECK(qsim_phase_flip(s, 2) == QSIM_OK, "phase flip index 2");
    expect_amp(s, 2, -0.5, 0.0, 1e-14);
    expect_amp(s, 0, 0.5, 0.0, 1e-14);
    CHECK(qsim_phase_flip(s, 4) == QSIM_ERR_INVALID_ARGUMENT,
          "phase index out of bounds");
    expect_amp(s, 0, 0.5, 0.0, 1e-14);

    double probs[4];
    qsim_probabilities(s, probs);
    for (int i = 0; i < 4; i++) {
        CHECK(near(probs[i], 0.25, 1e-14), "Bell probabilities 1/4");
    }

    CHECK(qsim_sample(s, 0.0) == 0, "sample at 0");
    CHECK(qsim_sample(s, 0.249999) == 0, "sample in first bin");
    CHECK(qsim_sample(s, 0.25) == 1, "sample at second boundary");
    CHECK(qsim_sample(s, 0.5) == 2, "sample at third boundary");
    CHECK(qsim_sample(s, 0.75) == 3, "sample at fourth boundary");
    CHECK(qsim_sample(s, 0.999999) == 3, "sample near one");
    CHECK(qsim_sample(s, -0.1) == 0, "sample negative is safe");
    CHECK(qsim_sample(s, 1.0) == 0, "sample one is safe");
    CHECK(qsim_sample(s, NAN) == 0, "sample NaN is safe");
    CHECK(qsim_sample(NULL, 0.5) == 0, "sample null is safe");

    qsim_probabilities(NULL, probs);
    qsim_probabilities(s, NULL);
    CHECK(qsim_state(NULL) == NULL, "state null");

    qsim_destroy(s);
}

static void test_invalid_arguments(void) {
    double m[8];
    CHECK(qsim_fill_gate_matrix(m, QSIM_GATE_X, 0.0), "X matrix valid");
    double nan_matrix[8];
    memcpy(nan_matrix, m, sizeof(m));
    nan_matrix[0] = NAN;

    qsim_t *s = qsim_create(2);
    CHECK(s != NULL, "create invalid-argument state");
    if (s == NULL) {
        return;
    }
    CHECK(gate(s, QSIM_GATE_X, 1, 0.0) == QSIM_OK, "prepare nonzero state");
    double before[8];
    memcpy(before, qsim_state(s), sizeof(before));

    CHECK(qsim_apply_1q(NULL, 0, m) == QSIM_ERR_INVALID_ARGUMENT,
          "null state 1q");
    CHECK(qsim_apply_1q(s, 0, NULL) == QSIM_ERR_INVALID_ARGUMENT,
          "null matrix 1q");
    CHECK(qsim_apply_1q(s, -1, m) == QSIM_ERR_INVALID_ARGUMENT,
          "negative target");
    CHECK(qsim_apply_1q(s, 2, m) == QSIM_ERR_INVALID_ARGUMENT,
          "target out of range");
    CHECK(qsim_apply_1q(s, 0, nan_matrix) == QSIM_ERR_INVALID_ARGUMENT,
          "nonfinite matrix");

    CHECK(qsim_apply_controlled(NULL, 0, 1, m) == QSIM_ERR_INVALID_ARGUMENT,
          "null state controlled");
    CHECK(qsim_apply_controlled(s, 0, 1, NULL) == QSIM_ERR_INVALID_ARGUMENT,
          "null matrix controlled");
    CHECK(qsim_apply_controlled(s, 0, 0, m) == QSIM_ERR_INVALID_ARGUMENT,
          "control equals target");
    CHECK(qsim_apply_controlled(s, -1, 1, m) == QSIM_ERR_INVALID_ARGUMENT,
          "negative control");
    CHECK(qsim_apply_controlled(s, 0, 2, m) == QSIM_ERR_INVALID_ARGUMENT,
          "controlled target out of range");
    CHECK(qsim_apply_controlled(s, 0, 1, nan_matrix) ==
              QSIM_ERR_INVALID_ARGUMENT,
          "controlled nonfinite matrix");

    CHECK(qsim_phase_flip(NULL, 0) == QSIM_ERR_INVALID_ARGUMENT,
          "phase flip null state");
    CHECK(qsim_phase_flip(s, (size_t)4) == QSIM_ERR_INVALID_ARGUMENT,
          "phase flip out of range");

    const double *v = qsim_state(s);
    CHECK(v != NULL, "state after rejected operations");
    if (v != NULL) {
        for (int i = 0; i < 8; i++) {
            CHECK(near(v[i], before[i], 1e-15),
                  "rejected operations must not modify state");
        }
    }
    qsim_destroy(s);
}

int main(void) {
    test_create_reset();
    test_single_qubit_gates();
    test_two_qubit_gates();
    test_phase_flip_and_sampling();
    test_invalid_arguments();

    if (failures != 0) {
        fprintf(stderr, "%d engine test(s) failed\n", failures);
        return 1;
    }
    printf("engine tests passed\n");
    return 0;
}
