#include "qsim.h"

#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#if defined(QSIM_SIMD) && defined(__wasm_simd128__)
#include <wasm_simd128.h>
#define QSIM_USE_SIMD 1
#else
#define QSIM_USE_SIMD 0
#endif

/*
 * Optimized engine. The observable API and numerical results match
 * engine/src/baseline/baseline.c. Two optimizations sit behind the same
 * contract:
 *
 *  - Stride-blocked loops over the target qubit avoid testing a bit for every
 *    basis index and keep each memory access sequential.
 *  - Consecutive single-qubit gates on the same target are folded into one
 *    2x2 matrix before touching the state vector. Any other operation, and
 *    every observation of the state, flushes the pending matrix first.
 *
 * QSIM_DISABLE_FUSION compiles the same blocked/SIMD kernels without the
 * fusion buffer so benchmarks can separate the two effects.
 */
struct qsim {
    int n_qubits;
    size_t dim;
    double *amps;
#ifndef QSIM_DISABLE_FUSION
    int pending_target;
    int has_pending;
    double pending[8];
#endif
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

#ifndef QSIM_DISABLE_FUSION
static void multiply_matrices(double out[8], const double left[8],
                              const double right[8]) {
    double result[8];
    const double l00r = left[0], l00i = left[1];
    const double l01r = left[2], l01i = left[3];
    const double l10r = left[4], l10i = left[5];
    const double l11r = left[6], l11i = left[7];
    const double r00r = right[0], r00i = right[1];
    const double r01r = right[2], r01i = right[3];
    const double r10r = right[4], r10i = right[5];
    const double r11r = right[6], r11i = right[7];

    result[0] = (l00r * r00r - l00i * r00i) + (l01r * r10r - l01i * r10i);
    result[1] = (l00r * r00i + l00i * r00r) + (l01r * r10i + l01i * r10r);
    result[2] = (l00r * r01r - l00i * r01i) + (l01r * r11r - l01i * r11i);
    result[3] = (l00r * r01i + l00i * r01r) + (l01r * r11i + l01i * r11r);
    result[4] = (l10r * r00r - l10i * r00i) + (l11r * r10r - l11i * r10i);
    result[5] = (l10r * r00i + l10i * r00r) + (l11r * r10i + l11i * r10r);
    result[6] = (l10r * r01r - l10i * r01i) + (l11r * r11r - l11i * r11i);
    result[7] = (l10r * r01i + l10i * r01r) + (l11r * r11i + l11i * r11r);
    memcpy(out, result, sizeof(result));
}
#endif

static inline void apply_pair(double *a0, double *a1, const double m[8]) {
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

#if QSIM_USE_SIMD
static inline v128_t complex_mul(v128_t value, double mr, double mi) {
    const v128_t mr_vec = wasm_f64x2_splat(mr);
    const v128_t mi_vec = wasm_f64x2_splat(mi);
    const v128_t swapped = wasm_i8x16_shuffle(value, value, 8, 9, 10, 11, 12, 13,
                                              14, 15, 0, 1, 2, 3, 4, 5, 6, 7);
    const v128_t real_term = wasm_f64x2_mul(mr_vec, value);
    const v128_t imag_term =
        wasm_f64x2_mul(mi_vec, swapped);
    return wasm_f64x2_add(
        real_term, wasm_f64x2_mul(imag_term, wasm_f64x2_make(-1.0, 1.0)));
}

static inline void apply_pair_simd(double *a0, double *a1,
                                   const double m[8]) {
    const v128_t v0 = wasm_v128_load(a0);
    const v128_t v1 = wasm_v128_load(a1);
    const v128_t r0 = wasm_f64x2_add(complex_mul(v0, m[0], m[1]),
                                     complex_mul(v1, m[2], m[3]));
    const v128_t r1 = wasm_f64x2_add(complex_mul(v0, m[4], m[5]),
                                     complex_mul(v1, m[6], m[7]));
    wasm_v128_store(a0, r0);
    wasm_v128_store(a1, r1);
}
#endif

static void apply_stride_1q(double *amps, size_t dim, int target,
                            const double m[8]) {
    const size_t bit = (size_t)1 << target;
    const size_t block = bit << 1;

    for (size_t base = 0; base < dim; base += block) {
        size_t j = 0;
#if QSIM_USE_SIMD
        if (bit >= 2) {
            for (; j < bit; j++) {
                apply_pair_simd(&amps[2 * (base + j)],
                                &amps[2 * (base + j + bit)], m);
            }
        }
#endif
        for (; j < bit; j++) {
            apply_pair(&amps[2 * (base + j)], &amps[2 * (base + j + bit)], m);
        }
    }
}

static void apply_stride_controlled(double *amps, size_t dim, int control,
                                    int target, const double m[8]) {
    const size_t control_bit = (size_t)1 << control;
    const size_t bit = (size_t)1 << target;
    const size_t block = bit << 1;

    for (size_t base = 0; base < dim; base += block) {
        size_t j = 0;
#if QSIM_USE_SIMD
        if (bit >= 2 && control_bit >= block) {
            if ((base & control_bit) == 0) {
                continue;
            }
            for (; j < bit; j++) {
                apply_pair_simd(&amps[2 * (base + j)],
                                &amps[2 * (base + j + bit)], m);
            }
        }
#endif
        for (; j < bit; j++) {
            const size_t index = base + j;
            if ((index & control_bit) != 0) {
                apply_pair(&amps[2 * index], &amps[2 * (index + bit)], m);
            }
        }
    }
}

#ifndef QSIM_DISABLE_FUSION
static void flush_pending(qsim_t *s) {
    if (s == NULL || !s->has_pending) {
        return;
    }
    apply_stride_1q(s->amps, s->dim, s->pending_target, s->pending);
    s->has_pending = 0;
}
#else
static void flush_pending(qsim_t *s) {
    (void)s;
}
#endif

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
#ifndef QSIM_DISABLE_FUSION
    s->has_pending = 0;
#endif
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
#ifndef QSIM_DISABLE_FUSION
    s->has_pending = 0;
#endif
    memset(s->amps, 0, s->dim * 2 * sizeof(double));
    s->amps[0] = 1.0;
}

int qsim_apply_1q(qsim_t *s, int target, const double matrix[8]) {
    if (s == NULL || target < 0 || target >= s->n_qubits ||
        !matrix_is_valid(matrix)) {
        return QSIM_ERR_INVALID_ARGUMENT;
    }

#ifndef QSIM_DISABLE_FUSION
    if (s->has_pending && s->pending_target != target) {
        flush_pending(s);
    }
    if (s->has_pending) {
        multiply_matrices(s->pending, matrix, s->pending);
    } else {
        memcpy(s->pending, matrix, 8 * sizeof(double));
        s->pending_target = target;
        s->has_pending = 1;
    }
#else
    apply_stride_1q(s->amps, s->dim, target, matrix);
#endif
    return QSIM_OK;
}

int qsim_apply_controlled(qsim_t *s, int control, int target,
                          const double matrix[8]) {
    if (s == NULL || control < 0 || control >= s->n_qubits || target < 0 ||
        target >= s->n_qubits || control == target ||
        !matrix_is_valid(matrix)) {
        return QSIM_ERR_INVALID_ARGUMENT;
    }

    flush_pending(s);
    apply_stride_controlled(s->amps, s->dim, control, target, matrix);
    return QSIM_OK;
}

int qsim_phase_flip(qsim_t *s, size_t basis_index) {
    if (s == NULL || basis_index >= s->dim) {
        return QSIM_ERR_INVALID_ARGUMENT;
    }
    flush_pending(s);
    s->amps[2 * basis_index] = -s->amps[2 * basis_index];
    s->amps[2 * basis_index + 1] = -s->amps[2 * basis_index + 1];
    return QSIM_OK;
}

void qsim_probabilities(const qsim_t *s, double *out) {
    if (s == NULL || out == NULL) {
        return;
    }
    qsim_t *mutable_state = (qsim_t *)s;
    flush_pending(mutable_state);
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
    qsim_t *mutable_state = (qsim_t *)s;
    flush_pending(mutable_state);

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
    qsim_t *mutable_state = (qsim_t *)s;
    flush_pending(mutable_state);
    return s->amps;
}
