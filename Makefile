CC ?= cc
PYTHON ?= .venv/bin/python
EMCC ?= emcc

BUILD_DIR := build
ENGINE_INCLUDES := -Iengine/include -Iengine/src
CFLAGS_COMMON := -std=c11 -Wall -Wextra -Wpedantic -Werror $(ENGINE_INCLUDES)
OPTFLAGS ?= -O2
SAN_FLAGS := -O1 -g -fsanitize=address,undefined -fno-omit-frame-pointer

BASELINE_SRC := engine/src/baseline/baseline.c
OPTIMIZED_SRC := engine/src/optimized/optimized.c
TEST_SRC := engine/tests/test_engine.c

.PHONY: all test test-engine test-optimized test-sanitize sanitize \
	reference reference-build reference-all wasm web-deps web-build \
	web-test web-e2e bench offline clean

all: test wasm web-build

$(BUILD_DIR):
	mkdir -p $(BUILD_DIR)

$(BUILD_DIR)/test-baseline: $(BASELINE_SRC) $(TEST_SRC) engine/include/qsim.h engine/src/gates_internal.h | $(BUILD_DIR)
	$(CC) $(CFLAGS_COMMON) $(OPTFLAGS) $(BASELINE_SRC) $(TEST_SRC) -o $@ -lm

$(BUILD_DIR)/test-optimized: $(OPTIMIZED_SRC) $(TEST_SRC) engine/include/qsim.h engine/src/gates_internal.h | $(BUILD_DIR)
	$(CC) $(CFLAGS_COMMON) $(OPTFLAGS) $(OPTIMIZED_SRC) $(TEST_SRC) -o $@ -lm

$(BUILD_DIR)/test-sanitize: $(BASELINE_SRC) $(TEST_SRC) engine/include/qsim.h engine/src/gates_internal.h | $(BUILD_DIR)
	$(CC) $(CFLAGS_COMMON) $(SAN_FLAGS) $(BASELINE_SRC) $(TEST_SRC) -o $@ -lm

test-engine: $(BUILD_DIR)/test-baseline
	./$(BUILD_DIR)/test-baseline

test-optimized: $(BUILD_DIR)/test-optimized
	./$(BUILD_DIR)/test-optimized

test-sanitize: $(BUILD_DIR)/test-sanitize
	./$(BUILD_DIR)/test-sanitize

sanitize: test-sanitize

test: test-engine test-sanitize

$(BUILD_DIR)/qsim-ref-baseline: $(BASELINE_SRC) tests/reference/qsim_runner.c engine/include/qsim.h engine/src/gates_internal.h | $(BUILD_DIR)
	$(CC) $(CFLAGS_COMMON) $(OPTFLAGS) $(BASELINE_SRC) tests/reference/qsim_runner.c -o $@ -lm

reference-build: $(BUILD_DIR)/qsim-ref-baseline

reference: reference-build
	$(PYTHON) tests/reference/test_qiskit.py --engine baseline

reference-all: reference-build
	$(PYTHON) tests/reference/test_qiskit.py --engine both

wasm:
	bash wasm/build.sh

web-deps:
	npm --prefix web install

web-build:
	npm --prefix web run build

web-test:
	npm --prefix web run test

web-e2e:
	npm --prefix web run test:e2e

bench:
	bash bench/scripts/run.sh

offline:
	bash scripts/build-offline.sh

clean:
	rm -rf $(BUILD_DIR) web/dist dist-offline
