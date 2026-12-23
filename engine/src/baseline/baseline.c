#include "qsim.h"

#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

struct qsim {
    int n_qubits;
    size_t dim;
    double *amps;
};

static int matrix_is_valid(const double m[8]) {
    if (m == NULL) {
        return 0;
    }
    for (int i = 0; i < 8; i++) {
        if (!isfinite(m[i])) {
            return 0;
        }
    }
    return 1;
}

static void apply_pair(double *a0, double *a1, const double m[8]) {
    const double a0r = a0[0];
    const double a0i = a0[1];
    const double a1r = a1[0];
    const double a1i = a1[1];

    const double m00r = m[0], m00i = m[1];
    const double m01r = m[2], m01i = m[3];
    const double m10r = m[4], m10i = m[5];
    const double m11r = m[6], m11i = m[7];

    a0[0] = (m00r * a0r - m00i * a0i) + (m01r * a1r - m01i * a1i);
    a0[1] = (m00r * a0i + m00i * a0r) + (m01r * a1i + m01i * a1r);
    a1[0] = (m10r * a0r - m10i * a0i) + (m11r * a1r - m11i * a1i);
    a1[1] = (m10r * a0i + m10i * a0r) + (m11r * a1i + m11i * a1r);
}

qsim_t *qsim_create(int n_qubits) {
    if (n_qubits < QSIM_MIN_QUBITS || n_qubits > QSIM_MAX_QUBITS) {
        return NULL;
    }

    qsim_t *s = (qsim_t *)calloc(1, sizeof(*s));
    if (s == NULL) {
        return NULL;
    }

    s->n_qubits = n_qubits;
    s->dim = (size_t)1 << n_qubits;
    s->amps = (double *)calloc(s->dim * 2, sizeof(double));
    if (s->amps == NULL) {
        free(s);
        return NULL;
    }
    s->amps[0] = 1.0;
    return s;
}

void qsim_destroy(qsim_t *s) {
    if (s == NULL) {
        return;
    }
    free(s->amps);
    free(s);
}

void qsim_reset(qsim_t *s) {
    if (s == NULL) {
        return;
    }
    memset(s->amps, 0, s->dim * 2 * sizeof(double));
    s->amps[0] = 1.0;
}

int qsim_apply_1q(qsim_t *s, int target, const double matrix[8]) {
    if (s == NULL || target < 0 || target >= s->n_qubits ||
        !matrix_is_valid(matrix)) {
        return QSIM_ERR_INVALID_ARGUMENT;
    }

    const size_t bit = (size_t)1 << target;
    for (size_t i = 0; i < s->dim; i++) {
        if ((i & bit) == 0) {
            apply_pair(&s->amps[2 * i], &s->amps[2 * (i | bit)], matrix);
        }
    }
    return QSIM_OK;
}

int qsim_apply_controlled(qsim_t *s, int control, int target,
                          const double matrix[8]) {
    if (s == NULL || control < 0 || control >= s->n_qubits || target < 0 ||
        target >= s->n_qubits || control == target ||
        !matrix_is_valid(matrix)) {
        return QSIM_ERR_INVALID_ARGUMENT;
    }

    const size_t control_bit = (size_t)1 << control;
    const size_t target_bit = (size_t)1 << target;
    for (size_t i = 0; i < s->dim; i++) {
        if ((i & control_bit) != 0 && (i & target_bit) == 0) {
            apply_pair(&s->amps[2 * i], &s->amps[2 * (i | target_bit)], matrix);
        }
    }
    return QSIM_OK;
}

int qsim_phase_flip(qsim_t *s, size_t basis_index) {
    if (s == NULL || basis_index >= s->dim) {
        return QSIM_ERR_INVALID_ARGUMENT;
    }
    s->amps[2 * basis_index] = -s->amps[2 * basis_index];
    s->amps[2 * basis_index + 1] = -s->amps[2 * basis_index + 1];
    return QSIM_OK;
}

void qsim_probabilities(const qsim_t *s, double *out) {
    if (s == NULL || out == NULL) {
        return;
    }
    for (size_t i = 0; i < s->dim; i++) {
        const double re = s->amps[2 * i];
        const double im = s->amps[2 * i + 1];
        out[i] = re * re + im * im;
    }
}

size_t qsim_sample(const qsim_t *s, double random01) {
    if (s == NULL || !(random01 >= 0.0 && random01 < 1.0)) {
        return 0;
    }

    double total = 0.0;
    for (size_t i = 0; i < s->dim; i++) {
        const double re = s->amps[2 * i];
        const double im = s->amps[2 * i + 1];
        total += re * re + im * im;
    }
    if (!(total > 0.0) || !isfinite(total)) {
        return 0;
    }

    const double target = random01 * total;
    double cumulative = 0.0;
    for (size_t i = 0; i < s->dim; i++) {
        const double re = s->amps[2 * i];
        const double im = s->amps[2 * i + 1];
        cumulative += re * re + im * im;
        if (target < cumulative) {
            return i;
        }
    }
    return s->dim - 1;
}

const double *qsim_state(const qsim_t *s) {
    if (s == NULL) {
        return NULL;
    }
    return s->amps;
}
