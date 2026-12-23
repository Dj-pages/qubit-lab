#include "qsim.h"
#include "gates_internal.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int parse_gate(const char *name, qsim_gate_kind *kind) {
    if (strcmp(name, "h") == 0) {
        *kind = QSIM_GATE_H;
    } else if (strcmp(name, "x") == 0) {
        *kind = QSIM_GATE_X;
    } else if (strcmp(name, "y") == 0) {
        *kind = QSIM_GATE_Y;
    } else if (strcmp(name, "z") == 0) {
        *kind = QSIM_GATE_Z;
    } else if (strcmp(name, "s") == 0) {
        *kind = QSIM_GATE_S;
    } else if (strcmp(name, "t") == 0) {
        *kind = QSIM_GATE_T;
    } else if (strcmp(name, "rx") == 0) {
        *kind = QSIM_GATE_RX;
    } else if (strcmp(name, "ry") == 0) {
        *kind = QSIM_GATE_RY;
    } else if (strcmp(name, "rz") == 0) {
        *kind = QSIM_GATE_RZ;
    } else {
        return 0;
    }
    return 1;
}

static void print_amplitudes(const qsim_t *s, int n) {
    const size_t dim = (size_t)1 << n;
    const double *state = qsim_state(s);
    printf("STATE %zu\n", dim);
    for (size_t i = 0; i < dim; i++) {
        printf("%.17g %.17g\n", state[2 * i], state[2 * i + 1]);
    }
    printf("END\n");
    fflush(stdout);
}

int main(void) {
    char line[512];
    qsim_t *s = NULL;
    int n = 0;

    while (fgets(line, sizeof(line), stdin) != NULL) {
        if (strncmp(line, "BEGIN ", 6) == 0) {
            if (s != NULL) {
                fprintf(stderr, "nested BEGIN\n");
                qsim_destroy(s);
                return 2;
            }
            if (sscanf(line, "BEGIN %d", &n) != 1) {
                fprintf(stderr, "bad BEGIN line\n");
                return 2;
            }
            s = qsim_create(n);
            if (s == NULL) {
                fprintf(stderr, "qsim_create failed for n=%d\n", n);
                return 2;
            }
        } else if (strncmp(line, "GATE ", 5) == 0) {
            char name[16];
            int target;
            double theta;
            qsim_gate_kind kind;
            double matrix[8];
            if (s == NULL ||
                sscanf(line, "GATE %15s %d %lf", name, &target, &theta) != 3 ||
                !parse_gate(name, &kind) ||
                !qsim_fill_gate_matrix(matrix, kind, theta) ||
                qsim_apply_1q(s, target, matrix) != QSIM_OK) {
                fprintf(stderr, "bad GATE line: %s", line);
                qsim_destroy(s);
                return 2;
            }
        } else if (strncmp(line, "CONTROLLED ", 11) == 0) {
            char name[16];
            int control;
            int target;
            double theta;
            qsim_gate_kind kind;
            double matrix[8];
            if (s == NULL ||
                sscanf(line, "CONTROLLED %15s %d %d %lf", name, &control,
                       &target, &theta) != 4 ||
                !parse_gate(name, &kind) ||
                !qsim_fill_gate_matrix(matrix, kind, theta) ||
                qsim_apply_controlled(s, control, target, matrix) != QSIM_OK) {
                fprintf(stderr, "bad CONTROLLED line: %s", line);
                qsim_destroy(s);
                return 2;
            }
        } else if (strncmp(line, "PHASE ", 6) == 0) {
            size_t index;
            if (s == NULL || sscanf(line, "PHASE %zu", &index) != 1 ||
                qsim_phase_flip(s, index) != QSIM_OK) {
                fprintf(stderr, "bad PHASE line: %s", line);
                qsim_destroy(s);
                return 2;
            }
        } else if (strncmp(line, "RESET", 5) == 0) {
            if (s == NULL) {
                fprintf(stderr, "RESET without circuit\n");
                return 2;
            }
            qsim_reset(s);
        } else if (strncmp(line, "END", 3) == 0) {
            if (s == NULL) {
                fprintf(stderr, "END without circuit\n");
                return 2;
            }
            print_amplitudes(s, n);
            qsim_destroy(s);
            s = NULL;
        } else if (line[0] == '\n' || line[0] == '\r' || line[0] == '#') {
            continue;
        } else {
            fprintf(stderr, "unknown line: %s", line);
            qsim_destroy(s);
            return 2;
        }
    }

    qsim_destroy(s);
    return 0;
}
