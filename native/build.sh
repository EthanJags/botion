#!/bin/sh
# Builds desktop/spotlight.node (universal arm64 + x86_64). N-API is ABI-stable, so Node's headers work for Electron.
set -e
cd "$(dirname "$0")/.."
H="${NODE_API_HEADERS:-$HOME/Library/Caches/node-gyp/$(node -p process.versions.node)/include/node}"
[ -f "$H/node_api.h" ] || { npx --yes node-gyp install >/dev/null; }
xcrun clang++ -std=c++17 -ObjC++ -fobjc-arc -O2 -bundle -undefined dynamic_lookup \
  -arch arm64 -arch x86_64 -mmacosx-version-min=11.0 -DNODE_GYP_MODULE_NAME=spotlight \
  -I "$H" -framework Foundation -framework CoreSpotlight -framework UniformTypeIdentifiers \
  native/spotlight.mm -o desktop/spotlight.node
echo built desktop/spotlight.node
