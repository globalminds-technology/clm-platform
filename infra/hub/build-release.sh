#!/usr/bin/env bash
# Builds the hub and substation binaries for release, with .sha256 files.
#   bash infra/hub/build-release.sh [out-dir]      (default: out/release)
# Upload the substation-* files to an https location (e.g. a GitHub release) and set
# SUBSTATION_DOWNLOAD_BASE on the backend to that address.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="${1:-$ROOT/out/release}"
mkdir -p "$OUT"
build() { # module dir, package, output name, GOOS, GOARCH
  (cd "$ROOT/$1" && CGO_ENABLED=0 GOOS=$4 GOARCH=$5 go build -trimpath -ldflags="-s -w" -o "$OUT/$3" "$2")
  (cd "$OUT" && sha256sum "$3" > "$3.sha256")
  echo "built $3"
}
build apps/hub ./cmd/hub clm-hub-linux-amd64 linux amd64
build apps/hub ./cmd/hub clm-hub-linux-arm64 linux arm64
build apps/gateway ./cmd/substation clm-substation-linux-amd64 linux amd64
build apps/gateway ./cmd/substation clm-substation-linux-arm64 linux arm64
build apps/gateway ./cmd/substation clm-substation-windows-amd64.exe windows amd64
echo "release files in $OUT"
