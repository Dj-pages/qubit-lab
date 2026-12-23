#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [ ! -d node_modules ]; then
  npm ci
fi

npm run build

rm -rf dist-offline
mkdir -p dist-offline
cp -R dist/. dist-offline/

cat > dist-offline/README.txt <<'EOF'
Qubit Lab — offline build
=========================

This directory is a complete static bundle. It contains no CDN, font, analytics
or network dependencies. The C engines are compiled to WebAssembly files in
wasm/ and the UI assets are under assets/.

Serve this directory from any local static file server, for example:

    python3 -m http.server 8080 --directory dist-offline

Then open http://localhost:8080/ in a modern browser. A file:// URL is not
supported because module workers and WebAssembly loading need an HTTP origin.

Five files are shipped in wasm/:
  qsim-baseline.js/.wasm           simple reference engine
  qsim-optimized-scalar.js/.wasm   blocked + fused engine, no SIMD
  qsim-optimized-simd.js/.wasm     blocked + fused + SIMD engine

All computation runs in the browser. Nothing is uploaded, and no quantum
hardware is used.
EOF

ARCHIVE_TMP="$(mktemp)"
tar -czf "$ARCHIVE_TMP" -C dist-offline .
mv "$ARCHIVE_TMP" dist-offline/qc-offline.tar.gz

echo "Offline bundle written to dist-offline/ (archive: dist-offline/qc-offline.tar.gz)"
