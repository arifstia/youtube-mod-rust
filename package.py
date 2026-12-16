#!/usr/bin/env python3
"""Paketkan folder dist/ menjadi .wgt (unsigned) dengan isi di root arsip."""
import os
import sys
import zipfile


def main() -> int:
    if len(sys.argv) != 3:
        print(f"pakai: {sys.argv[0]} <folder-dist> <file.wgt>", file=sys.stderr)
        return 2
    src, out = sys.argv[1], sys.argv[2]
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
        for root, dirs, files in os.walk(src):
            dirs.sort()
            for name in sorted(files):
                if name.endswith(".d.ts"):
                    continue
                full = os.path.join(root, name)
                zf.write(full, os.path.relpath(full, src))
    print(f"tertulis: {out} ({os.path.getsize(out)} bytes, unsigned)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
