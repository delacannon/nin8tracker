#!/usr/bin/env bash
# Builds the Furnace engine as WebAssembly and copies it into the web app.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
source "$ROOT/emsdk/emsdk_env.sh" >/dev/null 2>&1
BUILD="$ROOT/wasm/build"
OUT="${FW_OUT:-$ROOT/web/src/engine/wasm}"
FLAGS="-O3 -fwasm-exceptions"
LINK="-fwasm-exceptions -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=${FW_ENV:-web,worker} -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=134217728 -sSTACK_SIZE=1048576 -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAP16,HEAP32,HEAPF32,UTF8ToString,stringToUTF8,lengthBytesUTF8 -sEXPORTED_FUNCTIONS=_malloc,_free --no-entry"
emcmake cmake -S "$ROOT/furnace" -B "$BUILD" -G Ninja \
  -DCMAKE_BUILD_TYPE=Release \
  -DFURNACE_WEB_BRIDGE="$ROOT/wasm/bridge.cpp" \
  -DBUILD_GUI=OFF -DUSE_SDL2=OFF -DUSE_RTMIDI=OFF -DWITH_PORTAUDIO=OFF -DWITH_JACK=OFF \
  -DUSE_BACKWARD=OFF -DWITH_LOCALE=OFF -DUSE_SNDFILE=OFF \
  -DCMAKE_C_FLAGS="$FLAGS" -DCMAKE_CXX_FLAGS="$FLAGS -include cstdlib" \
  -DCMAKE_EXE_LINKER_FLAGS="$LINK"
cmake --build "$BUILD" -j"$(nproc)" -- -k 0
mkdir -p "$OUT"
cp "$BUILD/furnace.js" "$BUILD/furnace.wasm" "$OUT/"
ls -la "$OUT"
