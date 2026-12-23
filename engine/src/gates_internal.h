#ifndef QSIM_GATES_INTERNAL_H
#define QSIM_GATES_INTERNAL_H

#include <math.h>

#define QSIM_PI 3.14159265358979323846264338327950288

typedef enum {
    QSIM_GATE_H = 0,
    QSIM_GATE_X,
    QSIM_GATE_Y,
    QSIM_GATE_Z,
    QSIM_GATE_S,
    QSIM_GATE_T,
    QSIM_GATE_RX,
    QSIM_GATE_RY,
    QSIM_GATE_RZ,
    QSIM_GATE_I
} qsim_gate_kind;

static inline void qsim_zero_matrix(double m[8]) {
    for (int i = 0; i < 8; i++) {
        m[i] = 0.0;
    }
}

static inline int qsim_fill_gate_matrix(double m[8], qsim_gate_kind kind,
                                        double theta) {
    const double inv_sqrt2 = 0.707106781186547524400844362104849039;
    qsim_zero_matrix(m);

    switch (kind) {
    case QSIM_GATE_H:
        m[0] = inv_sqrt2;
        m[2] = inv_sqrt2;
        m[4] = inv_sqrt2;
        m[6] = -inv_sqrt2;
        return 1;
    case QSIM_GATE_X:
        m[2] = 1.0;
        m[4] = 1.0;
        return 1;
    case QSIM_GATE_Y:
        m[3] = -1.0;
        m[5] = 1.0;
        return 1;
    case QSIM_GATE_Z:
        m[0] = 1.0;
        m[6] = -1.0;
        return 1;
    case QSIM_GATE_S:
        m[0] = 1.0;
        m[7] = 1.0;
        return 1;
    case QSIM_GATE_T: {
        if (!isfinite(theta)) {
            return 0;
        }
        const double c = cos(QSIM_PI / 4.0);
        m[0] = 1.0;
        m[6] = c;
        m[7] = c;
        return 1;
    }
    case QSIM_GATE_RX: {
        if (!isfinite(theta)) {
            return 0;
        }
        const double c = cos(theta / 2.0);
        const double s = sin(theta / 2.0);
        m[0] = c;
        m[3] = -s;
        m[5] = -s;
        m[6] = c;
        return 1;
    }
    case QSIM_GATE_RY: {
        if (!isfinite(theta)) {
            return 0;
        }
        const double c = cos(theta / 2.0);
        const double s = sin(theta / 2.0);
        m[0] = c;
        m[2] = -s;
        m[4] = s;
        m[6] = c;
        return 1;
    }
    case QSIM_GATE_RZ: {
        if (!isfinite(theta)) {
            return 0;
        }
        const double c = cos(theta / 2.0);
        const double s = sin(theta / 2.0);
        m[0] = c;
        m[1] = -s;
        m[6] = c;
        m[7] = s;
        return 1;
    }
    case QSIM_GATE_I:
        m[0] = 1.0;
        m[6] = 1.0;
        return 1;
    default:
        return 0;
    }
}

#endif
