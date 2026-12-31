#!/usr/bin/env bash
# Paketkan YouTube Mod Rust (pure ES5, Tizen 5.0+) menjadi youtube-mod-rust.wgt (unsigned).
set -euo pipefail

cd "$(dirname "$0")"

rm -rf dist
mkdir -p dist
cp config.xml icon.png index.html loader.js tv_user.js dist/

if command -v terser >/dev/null 2>&1; then
    echo "== minifikasi tv_user.js (ES5) =="
    terser tv_user.js --ecma 5 --compress --mangle -o dist/tv_user.js
else
    echo "== terser tidak ditemukan, salin tv_user.js tanpa minifikasi =="
fi

echo "== hitung & tanam SHA-256 (tv_user.js & index.html) ke dist/loader.js =="
python3 - << 'PYEOF'
import hashlib
from pathlib import Path

tv_hash = hashlib.sha256(Path("dist/tv_user.js").read_bytes()).hexdigest()
idx_hash = hashlib.sha256(Path("dist/index.html").read_bytes()).hexdigest()
ldr_path = Path("dist/loader.js")
text = ldr_path.read_text(encoding="utf-8")
text = text.replace("__AUTO_TV_SHA256__", tv_hash).replace("__AUTO_INDEX_SHA256__", idx_hash)
ldr_path.write_text(text, encoding="utf-8")
print(f"tv_user.js sha256: {tv_hash}")
print(f"index.html sha256: {idx_hash}")
PYEOF

if command -v terser >/dev/null 2>&1; then
    echo "== minifikasi loader.js (ES5) =="
    terser dist/loader.js --ecma 5 --compress --mangle -o dist/loader.js
fi

echo "== paketkan .wgt (unsigned) =="
python3 package.py dist youtube-mod-rust.wgt
ls -lh dist/loader.js dist/tv_user.js youtube-mod-rust.wgt
