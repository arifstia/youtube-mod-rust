#!/usr/bin/env bash
# Paketkan YouTube Mod Rust (pure ES5, Tizen 5.0+) menjadi youtube-mod-rust.wgt (unsigned).
set -euo pipefail

cd "$(dirname "$0")"

rm -rf dist
mkdir -p dist
cp config.xml icon.png index.html loader.js tv_user.js dist/

echo "== paketkan .wgt (unsigned) =="
python3 package.py dist youtube-mod-rust.wgt

echo "Selesai. Catatan: .wgt ini BELUM ditandatangani; untuk dipasang di Samsung TV"
echo "perlu ditandatangani dengan sertifikat Samsung lewat Tizen Studio/CLI atau Apps2Samsung."
ls -lh youtube-mod-rust.wgt
