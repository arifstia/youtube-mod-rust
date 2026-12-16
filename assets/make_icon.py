#!/usr/bin/env python3
"""Buat icon.png (512x512) bergaya glyph YouTube dari Simple Icons.

Di lingkungan ini tidak ada rsvg-convert/cairosvg, jadi PNG digambar
dengan PIL memakai mask: persegi membulat merah #FF0000 dengan lubang
segitiga play transparan di tengah. File sumber vektor asli disimpan
di assets/youtube.svg.
"""
from pathlib import Path

from PIL import Image, ImageDraw

S = 2048          # supersample
OUT = 512
MARGIN = 64
RADIUS = 360

mask = Image.new("L", (S, S), 0)
draw = ImageDraw.Draw(mask)
draw.rounded_rectangle([MARGIN, MARGIN, S - MARGIN, S - MARGIN], radius=RADIUS, fill=255)
draw.polygon([(850, 610), (850, 1438), (1580, 1024)], fill=0)

img = Image.new("RGBA", (S, S), (255, 0, 0, 255))
img.putalpha(mask)
img = img.resize((OUT, OUT), Image.LANCZOS)

target = Path(__file__).resolve().parent.parent / "icon.png"
img.save(target)

# Verifikasi dasar: sudut transparan, tengah segitiga transparan, atas merah pekat.
px = img.load()
assert px[5, 5][3] < 10, f"sudut harus transparan: {px[5, 5]}"
assert px[256, 256][3] < 10, f"tengah (segitiga) harus transparan: {px[256, 256]}"
top = px[256, 30]
assert top[3] > 250 and top[0] > 250 and top[1] < 10, f"atas harus merah pekat: {top}"
print(f"tertulis: {target} {img.size} {img.mode}")
