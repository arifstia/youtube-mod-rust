#!/usr/bin/env bash
# Build loader Rust/WASM lalu paketkan menjadi youtube-mod-rust.wgt (unsigned).
# Prasyarat: rustup + target wasm32-unknown-unknown + wasm-bindgen CLI
# dengan versi yang sama seperti di Cargo.lock.
set -euo pipefail

cd "$(dirname "$0")"

# Folder target Cargo di storage internal (bukan sdcard) agar build tidak
# terhambat batasan filesystem shared storage Android.
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/.cache/youtube-dummy-rust-target}"
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-1}"

if [ -f "$HOME/.cargo/env" ]; then
    # shellcheck disable=SC1091
    . "$HOME/.cargo/env"
fi

command -v cargo >/dev/null || { echo "cargo tidak ditemukan. Pasang dulu lewat rustup." >&2; exit 1; }
command -v wasm-bindgen >/dev/null || { echo "wasm-bindgen CLI tidak ditemukan di PATH." >&2; exit 1; }

echo "== cargo build (wasm32, release) =="
cargo build --release --target wasm32-unknown-unknown

WASM_FILE="$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/youtube_loader.wasm"
test -f "$WASM_FILE" || { echo "file wasm tidak ditemukan: $WASM_FILE" >&2; exit 1; }

echo "== wasm-bindgen -> dist/pkg =="
rm -rf dist/pkg
mkdir -p dist/pkg
wasm-bindgen --target web --out-dir dist/pkg --out-name youtube_loader "$WASM_FILE"

echo "== salin aset statis ke dist/ =="
cp config.xml icon.png index.html dist/

echo "== paketkan .wgt (unsigned) =="
python3 package.py dist youtube-mod-rust.wgt

echo "Selesai. Catatan: .wgt ini BELUM ditandatangani; untuk dipasang di Samsung TV"
echo "perlu ditandatangani dengan sertifikat Samsung lewat Tizen Studio/CLI."
ls -lh youtube-mod-rust.wgt dist/pkg
