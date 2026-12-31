#!/usr/bin/env python3
"""Regenerate the Expo app icons and splash images for both mobile apps from brand/sernus-mark.svg.

Run from the repo root:  python3 brand/_source/generate-app-icons.py
Needs Pillow (pip install pillow) and rsvg-convert (macOS: brew install librsvg); without rsvg-convert it
renders with sharp from apps/api (same librsvg inside; needs `pnpm install` and Node on PATH).
"""
import io, pathlib, re, shutil, subprocess
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[2]
TILE = (0xE4, 0xF1, 0xF0)  # Eggshell pale, icon C tile
MARK = (ROOT / 'brand' / 'sernus-mark.svg').read_text()
INNER = re.search(r'(<g .*</g>)', MARK, re.S).group(1)
APPS = ['apps/mobile-customer', 'apps/mobile-provider']


def svg(size, mark_scale, tile=None, radius=0):
    """Mark centred on a canvas of `size`, scaled to `mark_scale` of the canvas."""
    off = 32 * (1 - mark_scale)
    bg = f'<rect width="64" height="64" rx="{radius}" fill="#E4F1F0"/>' if tile else ''
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 64 64">{bg}'
            f'<g transform="translate({off} {off}) scale({mark_scale})">{INNER}</g></svg>')


SHARP = "let b=[];process.stdin.on('data',c=>b.push(c)).on('end',async()=>process.stdout.write(await require('sharp')(Buffer.concat(b)).png().toBuffer()))"


def render(src):
    if shutil.which('rsvg-convert'):
        png = subprocess.run(['rsvg-convert'], input=src.encode(), capture_output=True, check=True).stdout
    else:
        png = subprocess.run(['node', '-e', SHARP], input=src.encode(), capture_output=True, check=True, cwd=ROOT / 'apps' / 'api').stdout
    return Image.open(io.BytesIO(png)).convert('RGBA')


def monochrome(size, mark_scale, colour=(0, 0, 0)):
    """Single-colour mark for Android themed icons and the notification icon: gaps become transparent."""
    img = render(svg(size, mark_scale, tile=True))
    out = Image.new('RGBA', img.size, (0, 0, 0, 0))
    px, po = img.load(), out.load()
    for y in range(img.height):
        for x in range(img.width):
            r, g, b, _ = px[x, y]
            d = max(abs(r - TILE[0]), abs(g - TILE[1]), abs(b - TILE[2]))
            a = min(255, int(d * 255 / 90))  # 90 ~ distance from tile to the lighter loop colour
            po[x, y] = colour + (a,)
    return out


images = {
    'icon.png': render(svg(1024, 1.0, tile=True)),                     # square; stores round the corners
    'android-icon-background.png': Image.new('RGBA', (512, 512), TILE + (255,)),
    'android-icon-foreground.png': render(svg(512, 1.0)),              # mark spans ~57%, inside the 66% safe zone
    'android-icon-monochrome.png': monochrome(432, 1.0),
    'splash-icon.png': render(svg(512, 1.0)),                          # shown on #E4F1F0 at imageWidth
    'favicon.png': render(svg(48, 1.0, tile=True, radius=16)),
    # Android's status-bar and notification icon: white on transparent (Android tints it), 96 px for
    # xxxhdpi; the mark fills most of the 24 dp square because Android adds no padding of its own.
    'notification-icon.png': monochrome(96, 1.5, colour=(255, 255, 255)),
}

for app in APPS:
    dest = ROOT / app / 'assets' / 'images'
    for name, img in images.items():
        img.save(dest / name)
        print('wrote', dest / name)
