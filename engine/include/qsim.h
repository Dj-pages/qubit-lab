#ifndef QSIM_H
#define QSIM_H

#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

/*
 * Browser quantum circuit simulator engine contract.
 *
 * State layout: 2^n complex amplitudes as interleaved doubles
 * [re_0, im_0, re_1, im_1, ...]. Qubit 0 is the least significant bit
 * of the basis index, matching Qiskit's little-endian convention.
 *
 * A 2x2 complex matrix is stored row-major as eight doubles:
 * [m00.re, m00.im, m01.re, m01.im, m10.re, m10.im, m11.re, m11.im].
 *
 * All functions tolerate a NULL state without reading or writing memory.
 * The int-returning functions return QSIM_OK (0) on success and one of the
 * negative QSIM_ERR_* values for invalid input. qsim_create returns NULL for
 * an invalid qubit count or allocation failure. qsim_sample, qsim_probabilities
 * and qsim_state have no error return in the public contract; their safe
 * behaviour for invalid arguments is documented at each declaration.
 */

#define QSIM_OK 0
#define QSIM_ERR_INVALID_ARGUMENT (-1)
#define QSIM_ERR_OUT_OF_MEMORY (-2)

#define QSIM_MIN_QUBITS 1
#define QSIM_MAX_QUBITS 20

typedef struct qsim qsim_t;

/* Create a simulator in state |0...0>. Returns NULL unless 1 <= n_qubits <= 20. */
qsim_t *qsim_create(int n_qubits);

/* Release a simulator. Passing NULL is a no-op. */
void qsim_destroy(qsim_t *s);

/* Restore |0...0>. Passing NULL is a no-op. */
void qsim_reset(qsim_t *s);

/* Apply an arbitrary single-qubit 2x2 complex matrix to target. */
int qsim_apply_1q(qsim_t *s, int target, const double matrix[8]);

/* Apply matrix to target if and only if control is |1>. control != target. */
int qsim_apply_controlled(qsim_t *s, int control, int target,
                          const double matrix[8]);

/* Multiply the amplitude at basis_index by -1. */
int qsim_phase_flip(qsim_t *s, size_t basis_index);

/* Write 2^n probabilities |amplitude|^2. NULL arguments are ignored. */
void qsim_probabilities(const qsim_t *s, double *out);

/*
 * Sample a basis index from the probability distribution using random01
 * in [0, 1). Invalid random01 values (NaN, < 0, or >= 1) and NULL state
 * return 0. A non-normalised state whose total probability is zero also
 * returns 0. For a valid state, the result is always < 2^n.
 */
size_t qsim_sample(const qsim_t *s, double random01);

/* Return the interleaved amplitude array, or NULL if s is NULL. */
const double *qsim_state(const qsim_t *s);

#ifdef __cplusplus
}
#endif

#endif
