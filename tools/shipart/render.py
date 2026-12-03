#!/usr/bin/env python3
"""
Voyager — ship sprite generator.

Every ship is a tiny low-poly model (boxes, wedges and plates). It is drawn in a 3/4 view (nose toward the
viewer, lower left) with flat shading and a depth buffer at 4x resolution, then reduced to pixel art: each
pixel takes the colour of the face that covers most of it, faces get 1 px panel lines where they meet, the
silhouette gets a dark outline and a rim light, and engines get a dithered glow.

The sprites are colourless templates: every pixel is a grey level that stands for one material and shade
(hull, metal, accent, glass, glow, void, halo, outline). The game recolours them on the fly with any palette
(DATA.shipPalettes in js/data.js), so one image per ship type serves every faction.

Output:
  assets/ships/<type>.png   the grey templates (to look at); ship types have twenty-six designs: <type>.png and
                            <type>_2.png … <type>_26.png (a ship rolls one when it is built)
  assets/ships/sheet.png    all templates on one sheet (what the game loads, v0.113)
  js/shipsprites.js         where each template sits on the sheet, plus the grey -> (material, shade) table
  js/shipsprites-inline.js  the templates as data URIs, so the game can read the pixels when opened straight from disk

Run from the repository root:  python3 tools/shipart/render.py   (needs numpy and Pillow)
All ships share one scale (PXU pixels per model unit), so a Battleship really is bigger than a Fighter.
"""
import math, os, sys
import numpy as np
from PIL import Image

SS = 4            # supersampling factor
PXU = 50          # final pixels per model unit
PITCH = -38       # camera looks down at the ship
VIEW = -145      # yaw: nose toward the viewer, lower left
LIGHT = np.array([-0.45, 0.8, -0.4]); LIGHT /= np.linalg.norm(LIGHT)   # upper left, toward the viewer

# Shades per material (dark -> light). The template gives each (material, shade) its own grey level,
# close to how bright it looks in the Covenant palette, so the template still reads as a ship.
RAMP_SIZES = {'hull': 7, 'metal': 6, 'accent': 5, 'glass': 6, 'glow': 2, 'void': 1, 'halo': 2, 'outline': 1}
LOOK = {  # brightness reference for the grey levels (the Covenant colours)
    'hull':   ['#1c1814', '#3a332b', '#5a5145', '#7e7464', '#a89c86', '#d2c6aa', '#ece2c8'],
    'metal':  ['#121010', '#26221e', '#3c3630', '#56504a', '#787068', '#9a9088'],
    'accent': ['#3a140c', '#6a2414', '#9a3a1e', '#c0592e', '#e0804a'],
    'glass':  ['#081014', '#10232c', '#1c3a46', '#2e5a68', '#5aa0b0', '#a8e0e8'],
    'glow':   ['#ffb050', '#ffd890'], 'void': ['#050404'], 'halo': ['#ff7a30', '#c03018'], 'outline': ['#0a0807'],
}

def build_template():
    used, table, pal = set(), {}, {}
    for mat, n in RAMP_SIZES.items():
        pal[mat] = []
        for i in range(n):
            r, g, b = (int(LOOK[mat][i][k:k + 2], 16) for k in (1, 3, 5))
            v0 = int(round(0.3 * r + 0.59 * g + 0.11 * b))
            v = next(c for d in range(256) for c in (v0 + d, v0 - d) if 1 <= c <= 254 and c not in used)  # nearest free grey
            used.add(v); table[v] = [mat, i]
            pal[mat].append('#%02x%02x%02x' % (v, v, v))
    pal['halo'] = tuple(pal['halo'])
    return pal, table

TEMPLATE, GREY_TABLE = build_template()

def rgb(h): return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))

# ---------------------------------------------------------------- geometry (x right, y up, z = nose)
FACES = [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (2, 3, 7, 6), (1, 2, 6, 5), (0, 3, 7, 4)]

class Model:
    def __init__(self): self.parts, self.exhausts = [], []

    def block(self, x0, x1, y0, y1, z0, z1, mat='hull', fs=(1, 1), sh=(0, 0), over=None):
        """a box from z0 (back) to z1 (front); the front face can be scaled (fs) and shifted (sh)"""
        cx, cy, hx, hy = (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2
        v = [(cx - hx, cy - hy, z0), (cx + hx, cy - hy, z0), (cx + hx, cy + hy, z0), (cx - hx, cy + hy, z0),
             (cx + sh[0] - hx * fs[0], cy + sh[1] - hy * fs[1], z1), (cx + sh[0] + hx * fs[0], cy + sh[1] - hy * fs[1], z1),
             (cx + sh[0] + hx * fs[0], cy + sh[1] + hy * fs[1], z1), (cx + sh[0] - hx * fs[0], cy + sh[1] + hy * fs[1], z1)]
        self.parts.append((v, mat, over or {}))

    def plate(self, side, rx, rz0, rz1, tx, tz0, tz1, y=0.0, t=0.02, mat='hull', ty=None):
        """a thin swept plate (wing, fin): root at x = side*rx, tip at x = side*tx (tip height ty, default y)"""
        r, tip = side * rx, side * tx
        yt = y if ty is None else ty
        v = [(r, y - t, rz0), (tip, yt - t, tz0), (tip, yt + t, tz0), (r, y + t, rz0),
             (r, y - t, rz1), (tip, yt - t, tz1), (tip, yt + t, tz1), (r, y + t, rz1)]
        self.parts.append((v, mat, {}))

    def fin(self, x, y0, y1, z0, z1, t=0.018, mat='hull', sweep=0.5):
        """a vertical fin standing on y0, swept back toward its top"""
        self.block(x - t, x + t, y0, y1, z0, z1, mat, (1, sweep), (0, -(y1 - y0) * (1 - sweep) / 2))

    def ring(self, z, r, size=0.05, n=8, mat='metal', depth=0.06, x=0.0, y=0.0):
        """a ring of small blocks around the long axis (habitat rings, capacitor coils)"""
        for k in range(n):
            a = 2 * math.pi * k / n
            cx, cy = x + r * math.cos(a), y + r * math.sin(a)
            self.block(cx - size, cx + size, cy - size, cy + size, z - depth, z + depth, mat)

    def spike(self, x, y, z, w, length, mat='metal', up=0.0, out=0.0):
        """a tapering spike pointing forward (and optionally up/out)"""
        self.block(x - w, x + w, y - w, y + w, z, z + length, mat, (0.05, 0.05), (out, up))

    def egg(self, rx, ry, z0, z1, mat='hull', x=0.0, y=0.0, taper=0.4, mid=0.5):
        """a rounded body: two blocks meeting at their widest point, tapering to both ends"""
        zm = z0 + (z1 - z0) * mid
        self.block(x - rx, x + rx, y - ry, y + ry, zm, z1, mat, (taper, taper))
        self.block(x - rx, x + rx, y - ry, y + ry, zm, z0, mat, (taper * 0.8, taper * 0.8))

    def turret(self, x, y, z, size=0.06, barrel=0.28, twin=True):
        self.block(x - size, x + size, y, y + size * 0.6, z - size, z + size, 'metal')
        self.block(x - size * 0.7, x + size * 0.7, y + size * 0.6, y + size * 1.2, z - size * 0.6, z + size * 0.9, 'hull', (0.85, 0.7))
        bt = max(0.016, size * 0.22)
        for bx in ((-size * 0.3, size * 0.3) if twin else (0,)):
            self.block(x + bx - bt, x + bx + bt, y + size * 0.7, y + size * 0.7 + 2 * bt, z + size * 0.8, z + size + barrel, 'metal')

    def engine(self, x, y, z, w=0.09, h=0.09, length=0.3):
        self.block(x - w, x + w, y - h, y + h, z - length, z, 'metal', (0.9, 0.9), over={0: 'glow'})
        self.exhausts.append((x, y, z - length - 0.02))

    def gunpod(self, x, y, z0, z1, w=0.05, barrel=0.3, twin=True):
        self.block(x - w, x + w, y - w * 0.9, y + w * 0.9, z0, z1, 'metal')
        for bx in ((-w * 0.45, w * 0.45) if twin else (0,)):
            self.block(x + bx - 0.013, x + bx + 0.013, y - 0.013, y + 0.013, z1, z1 + barrel, 'metal')

# ---------------------------------------------------------------- the ships
def scout(m):
    m.block(-0.09, 0.09, -0.05, 0.05, -0.45, 0.2)
    m.block(-0.09, 0.09, -0.05, 0.05, 0.2, 0.62, 'hull', (0.2, 0.3), (0, -0.02))                 # needle nose
    m.block(-0.055, 0.055, 0.05, 0.11, -0.05, 0.28, 'glass', (0.6, 0.3), (0, -0.02))
    m.block(-0.06, 0.06, 0.05, 0.09, -0.4, -0.05, 'hull', (0.9, 0.6))
    for sd in (-1, 1):
        m.plate(sd, 0.08, -0.4, -0.08, 0.36, -0.5, -0.36, -0.01, 0.015)
        m.block(sd * 0.34 - 0.03 if sd > 0 else -0.37, sd * 0.34 + 0.03 if sd > 0 else -0.31, -0.03, 0.01, -0.52, -0.34, 'accent')
        m.block(sd * 0.05 - 0.01, sd * 0.05 + 0.01, 0.05, 0.18, -0.45, -0.28, 'hull', (1, 0.4), (0, -0.04))
    m.block(-0.012, 0.012, -0.08, -0.05, 0.1, 0.5, 'metal')                                          # sensor lance
    m.engine(0, 0, -0.45, 0.07, 0.05, 0.12)

def fighter(m):
    m.block(-0.17, 0.17, -0.07, 0.07, -0.55, 0.15)
    m.block(-0.17, 0.17, -0.07, 0.07, 0.15, 0.62, 'hull', (0.55, 0.45), (0, -0.02))
    m.block(-0.11, 0.11, 0.07, 0.15, -0.35, 0.18, 'hull', (0.8, 0.6), (0, -0.02))
    m.block(-0.085, 0.085, 0.07, 0.17, 0.0, 0.34, 'glass', (0.7, 0.35), (0, -0.03))
    m.block(-0.06, 0.06, 0.055, 0.075, 0.42, 0.52, 'accent', (0.7, 1))
    m.block(-0.012, 0.012, 0.165, 0.185, 0.0, 0.3, 'metal', (1, 0.4), (0, -0.04))
    m.block(-0.03, 0.03, 0.15, 0.18, -0.5, 0.0)
    for sd in (-1, 1):
        m.plate(sd, 0.16, -0.45, 0.05, 0.62, -0.62, -0.38, -0.01, 0.018)
        tx = sd * 0.6
        m.block(min(tx, tx + sd * 0.1), max(tx, tx + sd * 0.1), -0.035, 0.015, -0.66, -0.38, 'accent')
        m.engine(sd * 0.25, 0.01, -0.12, 0.08, 0.07, 0.56)
        m.gunpod(sd * 0.22, -0.05, -0.05, 0.42, 0.055, 0.3)
        m.block(sd * 0.19 - 0.035, sd * 0.19 + 0.035, -0.04, 0.06, -0.3, 0.1, 'metal', (1, 0.8), over={1: 'void'})
        m.block(sd * 0.1 - 0.012, sd * 0.1 + 0.012, 0.07, 0.24, -0.55, -0.32, 'hull', (1, 0.5), (0, -0.04))

def heavy(m):
    m.block(-0.22, 0.22, -0.09, 0.09, -0.6, 0.2)
    m.block(-0.22, 0.22, -0.09, 0.09, 0.2, 0.6, 'hull', (0.6, 0.5), (0, -0.02))
    m.block(-0.14, 0.14, 0.09, 0.18, -0.45, 0.15, 'hull', (0.85, 0.7))
    m.block(-0.09, 0.09, 0.09, 0.19, 0.05, 0.32, 'glass', (0.75, 0.4), (0, -0.03))
    m.block(-0.24, 0.24, 0.07, 0.1, -0.2, 0.0, 'accent')                                             # armour band
    for sd in (-1, 1):
        m.plate(sd, 0.2, -0.5, -0.05, 0.52, -0.6, -0.4, -0.02, 0.025)
        m.block(sd * 0.5 - 0.04 if sd > 0 else -0.54, sd * 0.5 + 0.04 if sd > 0 else -0.46, -0.05, 0.03, -0.62, -0.38, 'accent')
        m.engine(sd * 0.16, -0.01, -0.6, 0.09, 0.08, 0.15)
        m.gunpod(sd * 0.3, -0.06, -0.15, 0.35, 0.06, 0.28)
        m.gunpod(sd * 0.44, -0.05, -0.4, -0.05, 0.045, 0.2, twin=False)                              # wing guns
        m.block(sd * 0.12 - 0.014, sd * 0.12 + 0.014, 0.09, 0.26, -0.6, -0.38, 'hull', (1, 0.5), (0, -0.04))

def corvette(m):
    m.block(-0.2, 0.2, -0.1, 0.07, -0.75, 0.3)
    m.block(-0.2, 0.2, -0.1, 0.07, 0.3, 0.85, 'hull', (0.3, 0.45), (0, -0.03))
    m.block(-0.14, 0.14, -0.16, -0.1, -0.7, 0.6, 'metal', (0.5, 1))
    m.block(-0.11, 0.11, 0.07, 0.18, -0.45, -0.05, 'hull', (0.8, 1))
    m.block(-0.08, 0.08, 0.13, 0.17, -0.06, -0.03, 'glass')
    m.turret(0, 0.07, 0.3, 0.085, 0.3)
    for sd in (-1, 1):
        m.plate(sd, 0.18, -0.75, -0.3, 0.46, -0.85, -0.62, -0.02, 0.022)                             # swept fins
        m.block(sd * 0.44 - 0.035 if sd > 0 else -0.475, sd * 0.44 + 0.035 if sd > 0 else -0.405, -0.04, 0.0, -0.86, -0.62, 'accent')
        m.block(sd * 0.21 - 0.012, sd * 0.21 + 0.012, -0.06, 0.06, -0.5, 0.2, 'accent')
        m.engine(sd * 0.12, -0.02, -0.75, 0.085, 0.075, 0.18)
    m.block(-0.012, 0.012, 0.18, 0.36, -0.3, -0.26, 'metal')

def frigate(m):
    m.block(-0.26, 0.26, -0.12, 0.08, -0.9, 0.35)
    m.block(-0.26, 0.26, -0.12, 0.08, 0.35, 0.95, 'hull', (0.35, 0.5), (0, -0.03))
    m.block(-0.18, 0.18, -0.2, -0.12, -0.8, 0.7, 'metal', (0.5, 1))
    for sd in (-1, 1):
        x = sd * 0.29
        m.block(x - 0.035, x + 0.035, -0.1, 0.05, -0.75, 0.3, 'metal')
        m.block(x - 0.037, x + 0.037, 0.04, 0.06, -0.6, 0.15, 'accent')
    m.block(-0.14, 0.14, 0.08, 0.2, -0.45, 0.0, 'hull', (0.85, 1))
    m.block(-0.09, 0.09, 0.2, 0.31, -0.38, -0.1, 'hull', (0.8, 1))
    m.block(-0.07, 0.07, 0.25, 0.3, -0.1, -0.06, 'glass')
    m.block(-0.012, 0.012, 0.31, 0.5, -0.3, -0.26, 'metal')
    m.turret(0, 0.08, 0.3, 0.1, 0.34)
    m.turret(0, 0.08, 0.62, 0.08, 0.26)
    for sd in (-1, 1):
        m.block(min(sd * 0.27, sd * 0.42), max(sd * 0.27, sd * 0.42), -0.07, 0.03, 0.0, 0.3, 'metal')
        m.turret(sd * 0.35, 0.03, 0.15, 0.06, 0.22)
    m.block(-0.3, 0.3, -0.14, 0.12, -1.05, -0.85, 'metal')
    m.block(-0.31, 0.31, 0.06, 0.13, -1.0, -0.9, 'accent')
    for x in (-0.18, 0, 0.18): m.engine(x, -0.02, -1.05, 0.075, 0.075, 0.14)

def gunboat(m):
    m.block(-0.34, 0.34, -0.14, 0.08, -0.75, 0.45)                                                   # a squat brick
    m.block(-0.34, 0.34, -0.14, 0.08, 0.45, 0.75, 'hull', (0.75, 0.6), (0, -0.03))
    m.block(-0.26, 0.26, -0.22, -0.14, -0.7, 0.6, 'metal', (0.7, 1))
    m.block(-0.36, 0.36, 0.06, 0.1, -0.7, -0.55, 'accent')
    m.block(-0.36, 0.36, 0.06, 0.1, 0.3, 0.42, 'accent')
    m.block(-0.12, 0.12, 0.08, 0.2, -0.65, -0.35, 'hull', (0.85, 1))
    m.block(-0.09, 0.09, 0.15, 0.19, -0.36, -0.33, 'glass')
    for z in (-0.18, 0.12, 0.45): m.turret(0, 0.08, z, 0.1, 0.3)
    for sd in (-1, 1):
        m.block(sd * 0.37 - 0.04 if sd > 0 else -0.41, sd * 0.37 + 0.04 if sd > 0 else -0.33, -0.12, 0.05, -0.6, 0.55, 'metal')
        m.engine(sd * 0.18, -0.03, -0.75, 0.1, 0.09, 0.14)

def destroyer(m):
    m.block(-0.26, 0.26, -0.13, 0.08, -1.3, 0.5)                                                     # long and lean
    m.block(-0.26, 0.26, -0.13, 0.08, 0.5, 1.35, 'hull', (0.2, 0.45), (0, -0.04))
    m.block(-0.18, 0.18, -0.21, -0.13, -1.2, 1.0, 'metal', (0.4, 1))
    for sd in (-1, 1):
        m.block(sd * 0.27 - 0.03 if sd > 0 else -0.3, sd * 0.27 + 0.03 if sd > 0 else -0.24, -0.11, 0.06, -1.2, 0.45, 'metal')
        m.block(sd * 0.272 - 0.032 if sd > 0 else -0.304, sd * 0.272 + 0.032 if sd > 0 else -0.24, 0.05, 0.075, -1.0, 0.2, 'accent')
        for z in (-0.75, -0.55): m.block(sd * 0.18 - 0.04, sd * 0.18 + 0.04, 0.08, 0.14, z - 0.08, z + 0.08, 'metal', over={1: 'void'})   # torpedo tubes
    m.block(-0.15, 0.15, 0.08, 0.22, -0.4, 0.1, 'hull', (0.85, 1))
    m.block(-0.1, 0.1, 0.22, 0.36, -0.32, 0.0, 'hull', (0.8, 1))
    m.block(-0.08, 0.08, 0.3, 0.35, 0.0, 0.03, 'glass')
    m.block(-0.012, 0.012, 0.36, 0.58, -0.25, -0.21, 'metal')
    m.turret(0, 0.08, 0.45, 0.11, 0.38)
    m.turret(0, 0.08, 0.85, 0.09, 0.32)
    m.turret(0, 0.08, -0.85, 0.08, 0.26)
    m.block(-0.3, 0.3, -0.15, 0.13, -1.45, -1.25, 'metal')
    m.block(-0.31, 0.31, 0.07, 0.14, -1.4, -1.3, 'accent')
    for x in (-0.18, 0, 0.18): m.engine(x, -0.02, -1.45, 0.08, 0.08, 0.12)

def battleship(m):
    m.block(-0.42, 0.42, -0.18, 0.1, -1.35, 0.6)
    m.block(-0.42, 0.42, -0.18, 0.1, 0.6, 1.25, 'hull', (0.4, 0.55), (0, -0.04))
    m.block(-0.06, 0.06, -0.16, 0.0, 1.25, 1.45, 'metal', (0.3, 0.5))
    m.block(-0.3, 0.3, -0.3, -0.18, -1.2, 1.0, 'metal', (0.5, 1))
    for sd in (-1, 1):
        x = sd * 0.45
        m.block(x - 0.04, x + 0.04, -0.16, 0.06, -1.25, 0.7, 'metal')
        m.block(x - 0.042, x + 0.042, 0.04, 0.07, -1.1, 0.5, 'accent')
    m.block(-0.26, 0.26, 0.1, 0.24, -0.95, 0.15, 'hull', (0.9, 1))
    m.block(-0.18, 0.18, 0.24, 0.38, -0.8, -0.05, 'hull', (0.85, 1))
    m.block(-0.11, 0.11, 0.38, 0.52, -0.65, -0.2, 'hull', (0.8, 1))
    m.block(-0.09, 0.09, 0.46, 0.5, -0.2, -0.17, 'glass')
    m.block(-0.03, 0.03, 0.52, 0.85, -0.5, -0.4, 'metal', (0.3, 1))
    for sd in (-1, 1): m.block(sd * 0.2 - 0.04, sd * 0.2 + 0.04, 0.24, 0.48, -0.95, -0.85, 'metal', (0.5, 1))
    m.turret(0, 0.1, 0.5, 0.14, 0.45)
    m.turret(0, 0.1, 0.95, 0.11, 0.36)
    m.turret(0, 0.24, 0.28, 0.1, 0.32)
    for sd in (-1, 1):
        for z in (-0.45, 0.15): m.turret(sd * 0.33, 0.1, z, 0.07, 0.2)
    m.block(-0.44, 0.44, -0.22, 0.16, -1.6, -1.35, 'metal')
    m.block(-0.45, 0.45, 0.1, 0.17, -1.55, -1.42, 'accent')
    for x in (-0.3, -0.1, 0.1, 0.3): m.engine(x, -0.04, -1.6, 0.08, 0.1, 0.12)

def carrier(m):
    m.block(-0.48, 0.48, -0.16, 0.06, -1.3, 1.0)                                                     # flight deck slab
    m.block(-0.48, 0.48, -0.16, 0.06, 1.0, 1.25, 'hull', (0.85, 0.6), (0, -0.03))
    m.block(-0.38, 0.38, -0.28, -0.16, -1.2, 1.1, 'metal', (0.8, 1))
    m.block(-0.34, 0.34, -0.12, 0.02, 1.1, 1.24, 'void')                                             # hangar mouth
    for z in (-1.0, -0.6, -0.2, 0.2, 0.6): m.block(-0.03, 0.03, 0.06, 0.075, z, z + 0.22, 'accent')   # deck centre line
    for sd in (-1, 1): m.block(sd * 0.46 - 0.02 if sd > 0 else -0.48, sd * 0.46 + 0.02 if sd > 0 else -0.44, 0.06, 0.08, -1.25, 1.2, 'accent')
    # the island: a tall tower on the right side
    m.block(0.24, 0.42, 0.06, 0.3, -0.7, -0.1, 'hull', (0.85, 1))
    m.block(0.27, 0.39, 0.3, 0.46, -0.6, -0.25, 'hull', (0.8, 1))
    m.block(0.27, 0.39, 0.38, 0.44, -0.25, -0.22, 'glass')
    m.block(0.32, 0.35, 0.46, 0.68, -0.5, -0.46, 'metal')
    m.turret(-0.3, 0.06, -0.9, 0.07, 0.2)
    m.turret(-0.3, 0.06, 0.4, 0.07, 0.2)
    m.block(-0.46, 0.46, -0.2, 0.1, -1.5, -1.3, 'metal')
    for x in (-0.3, -0.1, 0.1, 0.3): m.engine(x, -0.05, -1.5, 0.08, 0.08, 0.1)

# monsters: hull = flesh, metal = bone, accent = sinew, glass = eyes
def lurker(m):
    m.egg(0.2, 0.13, -0.5, 0.42, 'hull', taper=0.45, mid=0.55)
    m.egg(0.1, 0.06, -0.4, 0.25, 'accent', y=0.1, taper=0.3)                                         # dorsal sinew
    for sd in (-1, 1):
        m.block(sd * 0.09 - 0.035, sd * 0.09 + 0.035, 0.02, 0.09, 0.3, 0.38, 'glass')                # eyes
        m.spike(sd * 0.1, -0.06, 0.32, 0.035, 0.4, 'metal', -0.03, sd * 0.05)                        # claws
        m.spike(sd * 0.16, -0.03, 0.05, 0.03, 0.36, 'metal', -0.04, sd * 0.28)
        m.spike(sd * 0.15, -0.02, -0.25, 0.03, 0.32, 'accent', -0.02, sd * 0.26)                     # legs
    for z in (-0.3, -0.1, 0.1): m.spike(0, 0.12, z, 0.035, 0.16, 'metal', 0.13, 0)                     # back spines
    m.spike(0, -0.02, -0.45, 0.05, -0.32, 'accent', -0.02, 0)                                         # tail

def maw(m):
    m.egg(0.38, 0.22, -0.75, 0.5, 'hull', taper=0.55, mid=0.6)
    m.egg(0.2, 0.08, -0.6, 0.3, 'accent', y=0.18, taper=0.35)
    m.block(-0.2, 0.2, -0.1, 0.06, 0.44, 0.5, 'void')                                                 # the mouth
    for sd in (-1, 1):
        m.spike(sd * 0.2, 0.0, 0.4, 0.07, 0.55, 'metal', -0.05, -sd * 0.12)                           # mandibles
        m.spike(sd * 0.17, -0.1, 0.38, 0.05, 0.36, 'metal', -0.06, -sd * 0.1)
        for z in (-0.5, -0.2, 0.1): m.spike(sd * 0.32, -0.06, z, 0.045, 0.28, 'metal', -0.03, sd * 0.3)
        m.block(sd * 0.15 - 0.045, sd * 0.15 + 0.045, 0.1, 0.18, 0.34, 0.42, 'glass')
    for z in (-0.55, -0.3, -0.05, 0.2): m.spike(0, 0.2, z, 0.055, 0.22, 'metal', 0.17, 0)

# ---------------------------------------------------------------- the Void (v0.128): tentacle-infested ships and the Arbiter
# hull = dark flesh-plated hull, metal = pale bone-steel, accent = veins and tentacles, glass = eyes, glow = rift light
def tentacle(m, x, y, z, length, cx=0.0, cy=0.0, n=6, w=0.045, mat='accent', fwd=False):
    """a tapering, curling tentacle: n segments from (x, y, z) backward (or forward), bending by cx/cy at the tip"""
    sgn = 1 if fwd else -1
    px, py, pz = x, y, z
    for i in range(n):
        t0, t1 = i / n, (i + 1) / n
        nx, ny = x + cx * t1 * t1, y + cy * t1 * t1
        nz = z + sgn * length * t1
        w0, w1 = w * (1 - 0.75 * t0), w * (1 - 0.75 * t1)
        m.block(px - w0, px + w0, py - w0, py + w0, pz, nz, mat, (w1 / w0, w1 / w0), (nx - px, ny - py))
        px, py, pz = nx, ny, nz

def vspawn(m):     # Spawnling: a fleshy seed pod trailing a knot of tentacles
    m.egg(0.16, 0.13, -0.25, 0.45, 'hull', taper=0.45, mid=0.55)
    m.block(-0.07, 0.07, 0.05, 0.12, 0.3, 0.4, 'glass')
    for k, (dx, dy) in enumerate(((-0.25, 0.1), (0.25, 0.08), (-0.1, -0.2), (0.12, -0.18), (0, 0.22))):
        tentacle(m, dx * 0.3, dy * 0.3, -0.2, 0.45 + 0.05 * k, dx, dy, w=0.04)

def vlash(m):      # Lasher: an infested fighter, two whip tentacles reaching forward past its nose
    m.block(-0.1, 0.1, -0.05, 0.06, -0.4, 0.25)
    m.block(-0.1, 0.1, -0.05, 0.06, 0.25, 0.5, 'hull', (0.2, 0.3))
    for sd in (-1, 1):
        m.plate(sd, 0.09, -0.3, 0.0, 0.42, -0.4, -0.25, 0.0, 0.016)
        tentacle(m, sd * 0.3, 0.0, -0.25, 0.95, -sd * 0.18, 0.1, n=7, w=0.035, fwd=True)
    m.egg(0.06, 0.05, -0.05, 0.2, 'glass', y=0.07)
    tentacle(m, 0, 0, -0.4, 0.3, 0, -0.1, w=0.05)

def vleech(m):     # Leech: a segmented body with a round sucker mouth and a ring of teeth
    for i, z in enumerate((-0.45, -0.25, -0.05, 0.15)):
        r = 0.1 + 0.025 * i
        m.egg(r, r * 0.9, z, z + 0.22, 'hull' if i % 2 else 'accent', taper=0.7)
    m.block(-0.12, 0.12, -0.11, 0.11, 0.37, 0.4, 'void')
    m.ring(0.38, 0.13, 0.025, 8, 'metal', 0.03)
    for sd in (-1, 1): m.block(sd * 0.09 - 0.025, sd * 0.09 + 0.025, 0.09, 0.14, 0.2, 0.26, 'glass')
    tentacle(m, 0, 0, -0.45, 0.3, 0, 0.12, w=0.05)

def vwisp(m):      # Wisp: a drifting eye inside a cage of bone, its tendrils hanging below
    m.egg(0.12, 0.12, -0.1, 0.2, 'glass', taper=0.6)
    m.block(-0.05, 0.05, -0.04, 0.04, 0.17, 0.21, 'void')
    for k in range(6):
        a = 2 * math.pi * k / 6
        m.block(0.17 * math.cos(a) - 0.015, 0.17 * math.cos(a) + 0.015, 0.17 * math.sin(a) - 0.015, 0.17 * math.sin(a) + 0.015, -0.2, 0.3, 'metal', (0.2, 0.2), (-0.12 * math.cos(a), -0.12 * math.sin(a)))
    for dx in (-0.08, 0, 0.08): tentacle(m, dx, -0.1, -0.05, 0.5, dx * 2, -0.3, w=0.03)

def vhusk(m):      # Husk-skiff: a dead scout hull split open, a tentacle mass bursting from the wound
    m.block(-0.11, 0.11, -0.06, 0.06, -0.45, 0.2, 'metal')
    m.block(-0.11, 0.11, -0.06, 0.06, 0.2, 0.45, 'metal', (0.2, 0.3))
    m.egg(0.13, 0.12, -0.2, 0.15, 'hull', y=0.08, taper=0.5)
    for sd in (-1, 1):
        m.plate(sd, 0.1, -0.35, -0.05, 0.35, -0.42, -0.3, 0.0, 0.014, 'metal')
        tentacle(m, sd * 0.08, 0.12, 0.0, 0.5, sd * 0.3, 0.25, w=0.04)
    tentacle(m, 0, 0.15, -0.1, 0.45, 0, 0.35, w=0.045)
    m.block(-0.04, 0.04, 0.14, 0.2, 0.05, 0.1, 'glass')

def vreaver(m):    # Reaver: an infested corvette, its armour peeled back like petals, tentacles spilling out the bow
    m.block(-0.16, 0.16, -0.09, 0.08, -0.8, 0.35, 'metal')
    m.egg(0.2, 0.15, -0.3, 0.6, 'hull', y=0.03, taper=0.5)
    for sd in (-1, 1):
        m.plate(sd, 0.14, -0.1, 0.25, 0.38, 0.35, 0.55, 0.05, 0.015, 'metal', 0.2)              # peeled armour
        tentacle(m, sd * 0.08, 0.0, 0.5, 0.6, sd * 0.25, -0.05, n=7, w=0.05, fwd=True)
        m.engine(sd * 0.09, 0, -0.8, 0.06, 0.06, 0.12)
    tentacle(m, 0, 0.05, 0.55, 0.55, 0, 0.2, n=7, w=0.05, fwd=True)
    for z in (-0.1, 0.15): m.block(-0.05, 0.05, 0.14, 0.2, z, z + 0.06, 'glass')

def vbloom(m):     # Bloom: a flower of flesh opening around a glowing rift, petals edged with teeth
    m.egg(0.2, 0.2, -0.7, 0.0, 'hull', taper=0.5)
    m.egg(0.1, 0.1, -0.05, 0.25, 'glow')
    for k in range(6):
        a = 2 * math.pi * k / 6
        c, s = math.cos(a), math.sin(a)
        m.block(c * 0.12 - 0.07, c * 0.12 + 0.07, s * 0.12 - 0.07, s * 0.12 + 0.07, -0.1, 0.45, 'accent', (0.3, 0.3), (c * 0.3, s * 0.3))
        m.spike(c * 0.38, s * 0.38, 0.42, 0.02, 0.12, 'metal', s * 0.05, c * 0.05)
    tentacle(m, 0, 0, -0.7, 0.4, 0, -0.15, w=0.06)

def vgrasp(m):     # Grasper: a hull carried in a cage of four great curling arms
    m.egg(0.17, 0.14, -0.6, 0.45, 'hull', taper=0.55)
    m.block(-0.08, 0.08, 0.1, 0.16, 0.15, 0.35, 'glass', (0.6, 0.6))
    for sx, sy in ((-1, 1), (1, 1), (-1, -1), (1, -1)):
        tentacle(m, sx * 0.14, sy * 0.1, -0.3, 0.95, -sx * 0.25, -sy * 0.2, n=8, w=0.05, fwd=True)
    m.ring(-0.2, 0.18, 0.03, 8, 'metal', 0.04)
    m.engine(0, 0, -0.6, 0.07, 0.06, 0.1)

def vhive(m):      # Hive-hulk: a bloated sac studded with pores, bone struts holding it together
    m.egg(0.3, 0.25, -0.7, 0.6, 'hull', taper=0.6, mid=0.5)
    for z in (-0.4, -0.1, 0.2):
        for k in range(6):
            a = 2 * math.pi * k / 6 + z
            m.block(0.27 * math.cos(a) - 0.035, 0.27 * math.cos(a) + 0.035, 0.22 * math.sin(a) - 0.03, 0.22 * math.sin(a) + 0.03, z - 0.04, z + 0.04, 'void')
    for z in (-0.55, 0.45): m.ring(z, 0.24, 0.025, 10, 'metal', 0.025)
    for sd in (-1, 1): tentacle(m, sd * 0.15, -0.15, -0.6, 0.45, sd * 0.2, -0.2, w=0.05)
    m.block(-0.08, 0.08, 0.15, 0.22, 0.45, 0.55, 'glass')

def vcorrupt(m):   # Corrupted Frigate: a Covenant-style frigate taken over, veins over its plates, a tumour bridge
    m.block(-0.22, 0.22, -0.12, 0.08, -0.95, 0.45, 'metal')
    m.block(-0.22, 0.22, -0.12, 0.08, 0.45, 0.95, 'metal', (0.2, 0.5))
    for z in (-0.7, -0.35, 0.0, 0.35):
        for sd in (-1, 1): m.block(sd * 0.22 - 0.02, sd * 0.22 + 0.02, -0.1, 0.06, z - 0.15, z + 0.15, 'accent', (1, 1), (0, 0.03))
    m.egg(0.18, 0.16, -0.6, 0.0, 'hull', y=0.14, taper=0.5)
    m.block(-0.05, 0.05, 0.25, 0.3, -0.25, -0.15, 'glass')
    for sd in (-1, 1): tentacle(m, sd * 0.15, 0.15, -0.5, 0.6, sd * 0.3, 0.15, n=7, w=0.045)
    for x in (-0.12, 0.12): m.engine(x, -0.02, -0.95, 0.07, 0.07, 0.12)

def vdread(m):     # Dread Hulk: a battleship wreck dragged back to life by a parasite wrapped around its spine
    m.block(-0.36, 0.36, -0.18, 0.1, -1.5, 0.8, 'metal')
    m.block(-0.36, 0.36, -0.18, 0.1, 0.8, 1.4, 'metal', (0.3, 0.5))
    for i in range(9):
        z = -1.3 + i * 0.28; a = i * 1.1
        m.block(0.38 * math.cos(a) - 0.08, 0.38 * math.cos(a) + 0.08, 0.2 * math.sin(a) - 0.06 - 0.04, 0.2 * math.sin(a) + 0.06 - 0.04, z, z + 0.3, 'accent', (0.9, 0.9), (-0.25 * math.sin(a), 0.12 * math.cos(a)))
    m.egg(0.22, 0.2, -0.9, -0.1, 'hull', y=0.2, taper=0.5)
    for sd in (-1, 1): tentacle(m, sd * 0.2, 0.0, 1.2, 0.8, sd * 0.4, -0.1, n=8, w=0.07, fwd=True)
    for z in (-0.6, -0.3): m.block(-0.06, 0.06, 0.36, 0.42, z, z + 0.08, 'glass')

def vbehemoth(m):  # Behemoth: a vast flesh-ship, armoured scutes down its back, a fringe of tentacles at the stern
    m.egg(0.48, 0.32, -1.4, 1.2, 'hull', taper=0.5, mid=0.55)
    for i, z in enumerate((-0.9, -0.5, -0.1, 0.3, 0.7)):
        m.block(-0.2 + 0.02 * i, 0.2 - 0.02 * i, 0.26, 0.4, z - 0.16, z + 0.16, 'metal', (0.6, 1), (0, -0.04))
    for sd in (-1, 1):
        for z in (0.0, 0.6): m.block(sd * 0.36 - 0.05, sd * 0.36 + 0.05, 0.05, 0.13, z, z + 0.1, 'glass')
    for k in range(7):
        a = math.pi * (k / 6) - math.pi
        tentacle(m, 0.3 * math.cos(a), 0.2 * math.sin(a), -1.3, 0.8, 0.45 * math.cos(a), 0.3 * math.sin(a) - 0.1, n=7, w=0.06)
    m.block(-0.25, 0.25, -0.15, 0.05, 1.15, 1.22, 'void')

def vcathedral(m): # Flesh Cathedral: spires of bone over a pulsing nave, an eye in its rose window
    m.block(-0.4, 0.4, -0.2, 0.1, -1.4, 1.0, 'hull')
    m.block(-0.4, 0.4, -0.2, 0.1, 1.0, 1.35, 'hull', (0.2, 0.6))
    for z, h in ((-1.1, 0.7), (-0.6, 0.9), (-0.1, 0.65), (0.4, 0.5)):
        m.block(-0.07, 0.07, 0.1, h, z, z + 0.15, 'metal', (0.2, 1), (0, 0))
        for sd in (-1, 1): m.spike(sd * 0.28, 0.1, z, 0.04, 0.4, 'metal', 0.3, sd * 0.05)
    m.egg(0.16, 0.16, 0.85, 1.05, 'glass', y=0.15)
    m.block(-0.06, 0.06, 0.09, 0.21, 1.03, 1.06, 'void')
    for sd in (-1, 1): tentacle(m, sd * 0.35, -0.15, -1.2, 0.9, sd * 0.5, -0.3, n=8, w=0.06)

def vkraken(m):    # Kraken: a great mantle with eight arms trailing behind and a hooked beak
    m.egg(0.42, 0.36, -0.4, 1.3, 'hull', taper=0.35, mid=0.35)
    m.spike(0, -0.05, 1.25, 0.09, 0.3, 'metal', -0.12, 0)
    for sd in (-1, 1): m.egg(0.08, 0.07, 0.85, 1.05, 'glass', x=sd * 0.3, y=0.12)
    for k in range(8):
        a = 2 * math.pi * k / 8
        tentacle(m, 0.3 * math.cos(a), 0.25 * math.sin(a), -0.35, 1.3, 0.55 * math.cos(a), 0.45 * math.sin(a), n=9, w=0.07)

def vgulf(m):      # Gulf Maw: a mouth wider than a battleship, rows of teeth, a throat lit by the rift beyond
    m.egg(0.5, 0.36, -1.3, 0.9, 'hull', taper=0.75, mid=0.6)
    m.block(-0.38, 0.38, -0.26, 0.26, 0.86, 0.9, 'void')
    m.egg(0.12, 0.1, 0.7, 0.88, 'glow')
    for ring_r in (0.42, 0.33):
        for k in range(12):
            a = 2 * math.pi * k / 12
            m.spike(ring_r * math.cos(a), ring_r * 0.7 * math.sin(a), 0.82, 0.03, 0.22, 'metal', -0.12 * math.sin(a), -0.12 * math.cos(a))
    for sd in (-1, 1): tentacle(m, sd * 0.3, -0.1, -1.2, 0.7, sd * 0.4, 0.2, n=7, w=0.07)

# The Arbiter: three forms, each fought in turn (phase 1 → 2 → 3); gold = metal, obsidian = hull, rift = accent/glow
def arbiter1(m):   # the Arbiter, enthroned: a vast obsidian lance with a gilded halo and an all-seeing eye
    m.block(-0.3, 0.3, -0.2, 0.2, -1.6, 0.9, 'hull', (0.7, 0.7))
    m.block(-0.21, 0.21, -0.14, 0.14, 0.9, 1.75, 'hull', (0.05, 0.05))
    m.ring(-0.2, 0.62, 0.05, 20, 'metal', 0.05)                                                    # the halo
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        m.block(0.62 * math.cos(a) * 0.5 - 0.03, 0.62 * math.cos(a) * 0.5 + 0.03, 0.62 * math.sin(a) * 0.5 - 0.03, 0.62 * math.sin(a) * 0.5 + 0.03, -0.25, -0.15, 'metal', (1, 1), (0.31 * math.cos(a), 0.31 * math.sin(a)))
    for sd in (-1, 1):
        m.plate(sd, 0.28, -1.4, -0.4, 0.95, -1.7, -1.1, 0.0, 0.03, 'metal')                         # gilded wings
        m.plate(sd, 0.28, -0.5, 0.2, 0.6, -0.6, -0.2, 0.08, 0.025, 'hull')
    m.egg(0.14, 0.12, 0.45, 0.75, 'glass', y=0.17)
    m.block(-0.05, 0.05, 0.25, 0.32, 0.72, 0.76, 'void')
    for z in (-1.2, -0.8, -0.4, 0.0): m.block(-0.31, 0.31, -0.02, 0.02, z, z + 0.08, 'metal')
    m.engine(0, 0, -1.6, 0.14, 0.14, 0.2)

def arbiter2(m):   # the Arbiter, cracked open: the shell splits along its length and the rift pours out between the halves
    for sd in (-1, 1):
        m.block(sd * 0.22 - 0.13, sd * 0.22 + 0.13, -0.2, 0.2, -1.5, 0.8, 'hull', (0.7, 0.7), (sd * 0.08, 0))
        m.block(sd * 0.25 - 0.1, sd * 0.25 + 0.1, -0.14, 0.14, 0.8, 1.5, 'hull', (0.1, 0.1), (-sd * 0.15, 0))
        m.plate(sd, 0.34, -1.3, -0.4, 0.9, -1.6, -1.0, 0.0, 0.03, 'metal', -0.25)                  # broken wings
        tentacle(m, sd * 0.1, 0.0, 0.6, 0.9, sd * 0.35, 0.15, n=8, w=0.07, fwd=True)
        tentacle(m, sd * 0.12, 0.1, -1.3, 0.8, sd * 0.4, 0.35, n=7, w=0.06)
    m.block(-0.09, 0.09, -0.15, 0.15, -1.4, 1.2, 'glow', (0.5, 0.5))                                 # the rift between
    m.ring(-0.3, 0.6, 0.045, 14, 'metal', 0.05)
    m.egg(0.16, 0.14, 0.2, 0.55, 'glass', y=0.05)
    m.block(-0.06, 0.06, 0.12, 0.2, 0.52, 0.56, 'void')

def arbiter3(m):   # the Arbiter unbound: no ship left, an eye the size of a moon in a crown of tentacles and broken gold
    m.egg(0.55, 0.5, -0.6, 0.6, 'accent', taper=0.35)
    m.egg(0.42, 0.62, -0.4, 0.4, 'hull', taper=0.3)                                                  # the lids
    m.egg(0.36, 0.33, 0.25, 0.7, 'glass', taper=0.35)
    m.block(-0.12, 0.12, -0.22, 0.22, 0.66, 0.72, 'void')                                            # the pupil
    for k in range(10):
        a = 2 * math.pi * k / 10
        tentacle(m, 0.42 * math.cos(a), 0.38 * math.sin(a), -0.3, 1.3, 0.7 * math.cos(a), 0.6 * math.sin(a), n=9, w=0.08)
    for k in range(8):
        a = 2 * math.pi * k / 8 + 0.2
        m.spike(0.5 * math.cos(a), 0.46 * math.sin(a), 0.2, 0.05, 0.45, 'metal', 0.35 * math.sin(a), 0.35 * math.cos(a))
    m.ring(0.0, 0.75, 0.04, 16, 'metal', 0.04)
    m.egg(0.2, 0.2, -0.75, -0.4, 'glow')

VOID_MODELS = {'vspawn': vspawn, 'vlash': vlash, 'vleech': vleech, 'vwisp': vwisp, 'vhusk': vhusk,
               'vreaver': vreaver, 'vbloom': vbloom, 'vgrasp': vgrasp, 'vhive': vhive, 'vcorrupt': vcorrupt,
               'vdread': vdread, 'vbehemoth': vbehemoth, 'vcathedral': vcathedral, 'vkraken': vkraken, 'vgulf': vgulf,
               'arbiter1': arbiter1, 'arbiter2': arbiter2, 'arbiter3': arbiter3}

def defense(m):
    # an orbital bastion: a squat hub, four armoured arms, guns on top, a central spire
    m.block(-0.3, 0.3, -0.18, 0.12, -0.3, 0.3)
    m.block(-0.2, 0.2, 0.12, 0.26, -0.2, 0.2, 'hull', (0.85, 1))
    m.block(-0.03, 0.03, 0.26, 0.6, -0.03, 0.03, 'metal', (0.4, 1))
    m.block(-0.12, 0.12, 0.2, 0.24, 0.19, 0.21, 'glass')
    for (x0, x1, z0, z1) in ((-0.75, -0.3, -0.12, 0.12), (0.3, 0.75, -0.12, 0.12), (-0.12, 0.12, 0.3, 0.75), (-0.12, 0.12, -0.75, -0.3)):
        m.block(x0, x1, -0.1, 0.06, z0, z1, 'metal')
    for (x, z) in ((-0.65, 0), (0.65, 0), (0, 0.65), (0, -0.65)):
        m.block(x - 0.1, x + 0.1, -0.12, 0.1, z - 0.1, z + 0.1, 'hull')
        m.block(x - 0.105, x + 0.105, 0.06, 0.1, z - 0.105, z + 0.105, 'accent')
        m.turret(x, 0.1, z, 0.07, 0.22)
    m.turret(0, 0.26, 0.05, 0.09, 0.28)


# ---------------------------------------------------------------- variants: two more designs per ship type
# Small
def scout_b(m):    # sensor picket: a dish up front, an antenna ring, one big engine
    m.block(-0.07, 0.07, -0.06, 0.06, -0.45, 0.25)
    m.egg(0.17, 0.17, 0.22, 0.42, 'metal', taper=0.5, mid=0.3)                               # sensor dish
    m.block(-0.06, 0.06, -0.06, 0.06, 0.38, 0.44, 'glass')
    m.spike(0, 0, 0.44, 0.02, 0.28, 'metal')
    m.ring(-0.05, 0.16, 0.025, 8, 'accent', 0.03)
    m.block(-0.05, 0.05, 0.06, 0.12, -0.2, 0.1, 'glass', (0.8, 0.5))
    for sd in (-1, 1): m.plate(sd, 0.06, -0.42, -0.25, 0.3, -0.5, -0.42, 0.0, 0.012, 'metal', ty=sd * 0.0 + 0.12)
    m.fin(0, 0.06, 0.24, -0.45, -0.25)
    m.engine(0, 0, -0.45, 0.09, 0.08, 0.12)

def scout_c(m):    # needle probe with solar panel wings
    m.block(-0.05, 0.05, -0.05, 0.05, -0.5, 0.35)
    m.block(-0.05, 0.05, -0.05, 0.05, 0.35, 0.7, 'hull', (0.2, 0.2))
    m.block(-0.045, 0.045, 0.05, 0.1, 0.1, 0.3, 'glass', (0.6, 0.4))
    for sd in (-1, 1):
        m.plate(sd, 0.05, -0.15, 0.1, 0.42, -0.15, 0.1, 0.0, 0.01, 'glass')                    # solar panels
        m.block(sd * 0.42 - 0.015, sd * 0.42 + 0.015, -0.02, 0.02, -0.17, 0.12, 'accent')
        m.plate(sd, 0.04, -0.5, -0.36, 0.2, -0.56, -0.48, 0.0, 0.012, 'hull', ty=-0.08)
    m.fin(0, 0.05, 0.22, -0.5, -0.32)
    m.engine(0, 0, -0.5, 0.06, 0.05, 0.1)

def fighter_b(m):  # four wings in an X, guns on every tip
    m.block(-0.12, 0.12, -0.08, 0.08, -0.6, 0.2)
    m.block(-0.12, 0.12, -0.08, 0.08, 0.2, 0.65, 'hull', (0.35, 0.35))
    m.block(-0.07, 0.07, 0.08, 0.15, -0.05, 0.3, 'glass', (0.7, 0.4), (0, -0.02))
    m.block(-0.08, 0.08, 0.06, 0.1, 0.4, 0.5, 'accent', (0.6, 1))
    for sd in (-1, 1):
        for up in (-1, 1):
            m.plate(sd, 0.1, -0.5, -0.15, 0.55, -0.55, -0.3, up * 0.03, 0.015, 'hull', ty=up * 0.2)
            m.gunpod(sd * 0.55, up * 0.2, -0.55, -0.3, 0.03, 0.35, twin=False)
            m.engine(sd * 0.09, up * 0.05, -0.45, 0.05, 0.04, 0.18)
        m.block(min(sd * 0.3, sd * 0.4), max(sd * 0.3, sd * 0.4), 0.05, 0.09, -0.48, -0.35, 'accent')

def fighter_c(m):  # forward-swept interceptor with twin tails
    m.block(-0.13, 0.13, -0.07, 0.07, -0.55, 0.25)
    m.block(-0.13, 0.13, -0.07, 0.07, 0.25, 0.75, 'hull', (0.2, 0.35), (0, -0.02))
    m.block(-0.08, 0.08, 0.07, 0.15, 0.05, 0.4, 'glass', (0.6, 0.3), (0, -0.03))
    for sd in (-1, 1):
        m.plate(sd, 0.12, -0.35, -0.05, 0.6, -0.05, 0.22, -0.02, 0.018)                        # swept forward
        m.block(sd * 0.58 - 0.03 if sd > 0 else -0.61, sd * 0.58 + 0.03 if sd > 0 else -0.55, -0.04, 0.01, -0.06, 0.24, 'accent')
        m.gunpod(sd * 0.3, -0.04, -0.15, 0.2, 0.035, 0.3, twin=False)
        m.fin(sd * 0.1, 0.07, 0.28, -0.55, -0.3, 0.016, 'hull', 0.45)
        m.engine(sd * 0.08, 0, -0.55, 0.06, 0.06, 0.14)

def heavy_b(m):    # torpedo bomber: a flat wedge with a torpedo slung underneath
    m.block(-0.32, 0.32, -0.07, 0.07, -0.55, 0.1, 'hull', (0.5, 0.8))
    m.block(-0.16, 0.16, -0.07, 0.07, 0.1, 0.55, 'hull', (0.4, 0.5))
    m.block(-0.1, 0.1, 0.07, 0.15, -0.1, 0.25, 'glass', (0.7, 0.4), (0, -0.02))
    m.egg(0.08, 0.08, -0.35, 0.45, 'accent', y=-0.14, taper=0.3)                               # torpedo
    m.spike(0, -0.14, 0.4, 0.03, 0.18, 'metal')
    m.turret(0, 0.07, -0.3, 0.06, 0.18)
    for sd in (-1, 1):
        m.block(min(sd * 0.3, sd * 0.34), max(sd * 0.3, sd * 0.34), -0.05, 0.05, -0.55, -0.2, 'accent')
        m.engine(sd * 0.18, 0, -0.55, 0.08, 0.06, 0.14)
        m.fin(sd * 0.28, 0.05, 0.2, -0.55, -0.38)

def heavy_c(m):    # twin-boom gunship
    m.egg(0.11, 0.1, -0.3, 0.45, 'hull', taper=0.45, mid=0.5)                                 # cockpit pod
    m.block(-0.08, 0.08, 0.06, 0.13, 0.05, 0.3, 'glass', (0.7, 0.4))
    m.plate(1, 0.0, -0.3, -0.05, 0.36, -0.3, -0.05, 0.0, 0.02)
    m.plate(-1, 0.0, -0.3, -0.05, 0.36, -0.3, -0.05, 0.0, 0.02)
    for sd in (-1, 1):
        x = sd * 0.36
        m.block(x - 0.07, x + 0.07, -0.06, 0.06, -0.6, 0.3)                                    # booms
        m.block(x - 0.07, x + 0.07, -0.06, 0.06, 0.3, 0.45, 'hull', (0.5, 0.5))
        m.gunpod(x, -0.09, 0.0, 0.35, 0.04, 0.3)
        m.block(x - 0.072, x + 0.072, 0.05, 0.065, -0.4, 0.1, 'accent')
        m.fin(x, 0.06, 0.22, -0.6, -0.4)
        m.engine(x, 0, -0.6, 0.065, 0.055, 0.12)

# Medium
def corvette_b(m): # arrowhead with a dorsal fin
    m.block(-0.42, 0.42, -0.1, 0.07, -0.7, -0.1, 'hull', (0.55, 0.9))
    m.block(-0.23, 0.23, -0.1, 0.07, -0.1, 0.75, 'hull', (0.08, 0.4), (0, -0.02))
    m.block(-0.09, 0.09, 0.07, 0.17, -0.25, 0.25, 'hull', (0.6, 0.6))
    m.block(-0.07, 0.07, 0.12, 0.16, 0.2, 0.26, 'glass')
    m.fin(0, 0.17, 0.46, -0.7, -0.25, 0.022, 'accent', 0.4)
    m.turret(0, 0.07, 0.4, 0.07, 0.24)
    for sd in (-1, 1):
        m.gunpod(sd * 0.34, -0.05, -0.55, -0.15, 0.045, 0.25)
        m.block(min(sd * 0.36, sd * 0.43), max(sd * 0.36, sd * 0.43), 0.03, 0.07, -0.7, -0.4, 'accent')
        m.engine(sd * 0.22, -0.02, -0.7, 0.07, 0.06, 0.12)
    m.engine(0, -0.01, -0.7, 0.12, 0.09, 0.16)

def corvette_c(m): # hammerhead: a gun-laden prow on a thin spine
    m.block(-0.07, 0.07, -0.07, 0.07, -0.8, 0.3, 'metal')                                        # spine
    m.block(-0.45, 0.45, -0.09, 0.07, 0.3, 0.55, 'hull', (0.9, 0.8))                             # the hammer
    m.block(-0.46, 0.46, 0.04, 0.08, 0.42, 0.5, 'accent')
    m.block(-0.12, 0.12, 0.07, 0.15, 0.32, 0.5, 'glass', (0.9, 0.6))
    for sd in (-1, 1):
        m.gunpod(sd * 0.36, -0.02, 0.4, 0.55, 0.05, 0.3)
        m.plate(sd, 0.06, -0.45, -0.2, 0.3, -0.55, -0.38, 0.0, 0.015, 'metal', ty=0.08)       # radiators
    m.block(-0.18, 0.18, -0.12, 0.12, -0.3, 0.0, 'hull', (0.8, 0.8))                              # mid module
    m.turret(0, 0.12, -0.15, 0.065, 0.2)
    m.block(-0.2, 0.2, -0.13, 0.11, -0.95, -0.75, 'metal')
    for x in (-0.11, 0.11): m.engine(x, -0.01, -0.95, 0.075, 0.07, 0.12)

def frigate_b(m):  # spinal frigate: modules on a long spine, a habitat ring
    m.block(-0.06, 0.06, -0.06, 0.06, -1.0, 0.8, 'metal')                                        # spine
    m.egg(0.2, 0.18, 0.55, 1.05, 'hull', taper=0.4, mid=0.4)                                    # command dome
    m.block(-0.12, 0.12, 0.08, 0.17, 0.75, 0.92, 'glass', (0.7, 0.6))
    m.ring(0.2, 0.3, 0.075, 16, 'hull', 0.09)                                                   # habitat ring
    m.ring(0.2, 0.3, 0.077, 16, 'accent', 0.025)
    for k in range(4):                                                                           # spokes
        ang = math.pi / 4 + k * math.pi / 2
        cx, cy = 0.17 * math.cos(ang), 0.17 * math.sin(ang)
        m.block(cx - 0.025, cx + 0.025, cy - 0.025, cy + 0.025, 0.15, 0.25, 'metal')
    for sd in (-1, 1):
        m.block(sd * 0.09 - 0.07, sd * 0.09 + 0.07, -0.08, 0.08, -0.45, -0.05, 'hull')            # cargo pods
        m.block(sd * 0.1 - 0.072, sd * 0.1 + 0.072, 0.06, 0.09, -0.4, -0.1, 'accent')
        m.plate(sd, 0.06, -0.85, -0.6, 0.42, -0.9, -0.7, 0.0, 0.012, 'metal', ty=0.05)
    m.turret(0, 0.06, 0.4, 0.075, 0.26)
    m.egg(0.17, 0.17, -0.85, -0.5, 'metal', taper=0.6)                                          # reactor
    for x, y in ((-0.1, -0.08), (0.1, -0.08), (-0.1, 0.08), (0.1, 0.08)): m.engine(x, y, -1.0, 0.06, 0.06, 0.12)

def frigate_c(m):  # twin-hulled frigate
    for sd in (-1, 1):
        x = sd * 0.26
        m.egg(0.14, 0.13, -0.95, 0.85, 'hull', x=x, taper=0.45, mid=0.55)
        m.block(x - 0.05, x + 0.05, 0.11, 0.14, -0.7, 0.4, 'accent')
        m.turret(x, 0.12, 0.35, 0.07, 0.25)
        m.engine(x, 0, -0.95, 0.09, 0.09, 0.14)
    for z in (-0.5, 0.1): m.block(-0.26, 0.26, -0.04, 0.04, z - 0.08, z + 0.08, 'metal')            # crossbeams
    m.block(-0.1, 0.1, -0.05, 0.12, -0.35, 0.15, 'hull', (0.8, 1))                                 # command tower
    m.block(-0.08, 0.08, 0.12, 0.27, -0.3, 0.05, 'hull', (0.8, 1))
    m.block(-0.07, 0.07, 0.21, 0.26, 0.05, 0.08, 'glass')
    m.block(-0.01, 0.01, 0.27, 0.45, -0.2, -0.17, 'metal')

def gunboat_b(m):  # spinal cannon: a gun with a ship around it
    m.block(-0.32, 0.32, -0.12, 0.1, -0.8, -0.2, 'hull', (0.6, 0.8))
    m.block(-0.19, 0.19, -0.12, 0.1, -0.2, 0.3, 'hull', (0.7, 0.8))
    m.block(-0.06, 0.06, -0.05, 0.05, 0.3, 1.05, 'metal')                                       # the cannon
    for z in (0.45, 0.65, 0.85): m.ring(z, 0.09, 0.03, 8, 'accent', 0.03)                       # capacitor coils
    m.block(-0.03, 0.03, -0.03, 0.03, 1.05, 1.1, 'glow')
    m.block(-0.11, 0.11, 0.1, 0.2, -0.55, -0.15, 'hull', (0.8, 1))
    m.block(-0.08, 0.08, 0.15, 0.19, -0.15, -0.12, 'glass')
    for sd in (-1, 1):
        m.turret(sd * 0.2, 0.1, -0.35, 0.06, 0.2)
        m.plate(sd, 0.3, -0.75, -0.45, 0.55, -0.8, -0.6, 0.0, 0.015, 'metal', ty=0.12)
        m.engine(sd * 0.17, -0.01, -0.8, 0.09, 0.08, 0.14)

def gunboat_c(m):  # weapons block: turrets on every face, radiator wings
    m.block(-0.3, 0.3, -0.2, 0.15, -0.6, 0.45)
    m.block(-0.3, 0.3, -0.2, 0.15, 0.45, 0.65, 'hull', (0.8, 0.7))
    m.block(-0.31, 0.31, 0.12, 0.16, -0.1, 0.05, 'accent')
    for z in (0.3, -0.3): m.turret(0, 0.15, z, 0.1, 0.3)
    for sd in (-1, 1):
        m.block(min(sd * 0.3, sd * 0.38), max(sd * 0.3, sd * 0.38), -0.08, 0.02, -0.05, 0.25, 'metal')
        m.turret(sd * 0.34, 0.02, 0.1, 0.055, 0.22)
        m.plate(sd, 0.3, -0.6, -0.42, 0.7, -0.62, -0.5, -0.02, 0.012, 'accent')              # radiators
        m.plate(sd, 0.3, -0.42, -0.36, 0.7, -0.5, -0.46, -0.02, 0.013, 'metal')
    m.block(-0.08, 0.08, 0.15, 0.24, 0.45, 0.55, 'glass')
    for x in (-0.15, 0.15): m.engine(x, -0.03, -0.6, 0.1, 0.1, 0.12)

# Large
def destroyer_b(m):  # dagger: a long blade with fins above and below
    m.block(-0.3, 0.3, -0.12, 0.1, -1.4, 0.3, 'hull', (0.8, 0.9))
    m.block(-0.24, 0.24, -0.11, 0.09, 0.3, 1.5, 'hull', (0.05, 0.3), (0, -0.02))
    m.fin(0, 0.1, 0.5, -1.35, -0.6, 0.025, 'hull', 0.5)
    m.fin(0, 0.47, 0.5, -1.2, -0.8, 0.026, 'accent', 0.9)
    m.block(-0.025, 0.025, -0.45, -0.12, -1.3, -0.6, 'hull', (1, 0.5), (0, 0.08))                # ventral fin
    for z in (0.65, 0.25, -0.15): m.turret(0, 0.1, z, 0.1, 0.32)
    m.block(-0.12, 0.12, 0.1, 0.24, -0.6, -0.3, 'hull', (0.8, 1))
    m.block(-0.09, 0.09, 0.18, 0.22, -0.3, -0.27, 'glass')
    for sd in (-1, 1):
        m.block(min(sd * 0.29, sd * 0.33), max(sd * 0.29, sd * 0.33), -0.08, 0.06, -1.2, 0.2, 'accent')
        m.plate(sd, 0.3, -1.4, -1.0, 0.6, -1.5, -1.25, 0.0, 0.02)
    for x in (-0.16, 0, 0.16): m.engine(x, -0.01, -1.4, 0.08, 0.08, 0.14)

def destroyer_c(m):  # lance: a heavy prow on a long spine, missile wings
    m.block(-0.08, 0.08, -0.08, 0.08, -1.3, 0.6, 'metal')                                        # spine
    m.block(-0.32, 0.32, -0.16, 0.12, 0.6, 1.0, 'hull', (0.85, 0.8))                             # prow block
    m.block(-0.32, 0.32, -0.16, 0.12, 1.0, 1.45, 'hull', (0.15, 0.3), (0, -0.03))
    m.block(-0.33, 0.33, 0.08, 0.13, 0.75, 0.95, 'accent')
    m.turret(0, 0.12, 0.85, 0.11, 0.36)
    m.block(-0.15, 0.15, -0.12, 0.14, -0.4, 0.1, 'hull', (0.85, 0.9))                              # mid section
    m.block(-0.1, 0.1, 0.14, 0.26, -0.3, 0.0, 'hull', (0.8, 1))
    m.block(-0.08, 0.08, 0.2, 0.25, 0.0, 0.03, 'glass')
    for sd in (-1, 1):
        m.plate(sd, 0.12, -0.35, 0.05, 0.62, -0.5, -0.2, 0.0, 0.025)                           # wings
        for z in (-0.42, -0.3): m.block(sd * 0.55 - 0.05, sd * 0.55 + 0.05, 0.02, 0.09, z - 0.05, z + 0.05, 'metal', over={1: 'void'})  # missile pods
        m.block(min(sd * 0.6, sd * 0.64), max(sd * 0.6, sd * 0.64), -0.03, 0.03, -0.5, -0.2, 'accent')
    m.block(-0.3, 0.3, -0.18, 0.16, -1.55, -1.25, 'metal')
    for x in (-0.18, 0, 0.18): m.engine(x, -0.01, -1.55, 0.08, 0.09, 0.12)

def battleship_b(m):  # cathedral: spires, buttresses, a rose window
    m.block(-0.38, 0.38, -0.2, 0.12, -1.4, 0.8)
    m.block(-0.38, 0.38, -0.2, 0.12, 0.8, 1.35, 'hull', (0.3, 0.5), (0, -0.04))
    m.block(-0.3, 0.3, 0.12, 0.3, -1.1, 0.5, 'hull', (0.9, 1))                                  # nave
    m.block(-0.2, 0.2, 0.3, 0.44, -0.9, 0.2, 'hull', (0.85, 1))
    m.block(-0.12, 0.12, 0.3, 0.42, 0.5, 0.54, 'glass')                                          # rose window
    for z, h in ((0.1, 0.85), (-0.45, 1.0), (-0.85, 0.75)):                                       # spires
        m.block(-0.07, 0.07, 0.44, h, z - 0.07, z + 0.07, 'hull', (0.15, 1), (0, 0))
        m.block(-0.075, 0.075, 0.44, 0.5, z - 0.075, z + 0.075, 'accent')
    for sd in (-1, 1):
        for z in (-0.9, -0.5, -0.1, 0.3):
            m.fin(sd * 0.34, 0.1, 0.3, z - 0.1, z + 0.08, 0.025, 'metal', 0.3)                    # buttresses
        m.turret(sd * 0.26, 0.3, 0.35, 0.08, 0.25)
        m.block(min(sd * 0.38, sd * 0.42), max(sd * 0.38, sd * 0.42), -0.15, 0.08, -1.3, 0.75, 'metal')
    m.turret(0, 0.12, 0.95, 0.13, 0.42)
    m.block(-0.4, 0.4, -0.24, 0.16, -1.65, -1.4, 'metal')
    for x in (-0.26, -0.09, 0.09, 0.26): m.engine(x, -0.04, -1.65, 0.075, 0.1, 0.12)

def battleship_c(m):  # wedge dreadnought: a vast flat arrowhead with a command tower at the stern
    m.block(-0.75, 0.75, -0.16, 0.1, -1.3, -0.6, 'hull', (0.75, 1))
    m.block(-0.56, 0.56, -0.16, 0.1, -0.6, 1.4, 'hull', (0.04, 0.4), (0, -0.04))
    m.block(-0.5, 0.5, -0.3, -0.16, -1.2, 0.6, 'metal', (0.3, 1))
    m.block(-0.3, 0.3, 0.1, 0.22, -1.25, -0.4, 'hull', (0.7, 1))                                  # stepped tower
    m.block(-0.2, 0.2, 0.22, 0.36, -1.15, -0.65, 'hull', (0.8, 1))
    m.block(-0.18, 0.18, 0.3, 0.35, -0.65, -0.62, 'glass')
    for sd in (-1, 1):
        m.block(sd * 0.12 - 0.05, sd * 0.12 + 0.05, 0.36, 0.48, -1.0, -0.88, 'metal', (0.6, 1))   # sensor domes
        for z, x in ((-0.25, 0.4), (0.15, 0.3), (0.55, 0.18)): m.turret(sd * x, 0.1, z, 0.08, 0.26)
        m.plate(sd, 0.05, -0.6, 1.3, 0.62, -0.6, -0.55, 0.1, 0.012, 'accent', ty=0.1) if False else None
        m.block(min(sd * 0.7, sd * 0.76), max(sd * 0.7, sd * 0.76), -0.14, 0.06, -1.3, -0.65, 'accent')
    m.block(-0.04, 0.04, 0.1, 0.13, -0.5, 1.2, 'accent')                                          # centre stripe
    m.block(-0.6, 0.6, -0.2, 0.14, -1.5, -1.3, 'metal')
    for x in (-0.42, -0.21, 0, 0.21, 0.42): m.engine(x, -0.03, -1.5, 0.08, 0.1, 0.12)

def carrier_b(m):  # twin-hull carrier: two flight hulls and a bridge between them
    for sd in (-1, 1):
        x = sd * 0.36
        m.block(x - 0.2, x + 0.2, -0.16, 0.08, -1.3, 1.0)
        m.block(x - 0.2, x + 0.2, -0.16, 0.08, 1.0, 1.2, 'hull', (0.7, 0.6))
        m.block(x - 0.15, x + 0.15, -0.12, 0.04, 1.08, 1.21, 'void')                             # hangar mouth
        for z in (-0.9, -0.4, 0.1, 0.6): m.block(x - 0.02, x + 0.02, 0.08, 0.095, z, z + 0.25, 'accent')
        m.engine(x - 0.08, -0.04, -1.3, 0.07, 0.08, 0.1)
        m.engine(x + 0.08, -0.04, -1.3, 0.07, 0.08, 0.1)
    m.block(-0.16, 0.16, -0.08, 0.06, -0.9, 0.4, 'metal')                                         # connecting deck
    m.block(-0.12, 0.12, 0.06, 0.24, -0.5, -0.05, 'hull', (0.85, 1))                               # bridge
    m.block(-0.08, 0.08, 0.24, 0.36, -0.42, -0.15, 'hull', (0.8, 1))
    m.block(-0.07, 0.07, 0.3, 0.35, -0.15, -0.12, 'glass')
    m.block(-0.01, 0.01, 0.36, 0.55, -0.32, -0.28, 'metal')
    m.turret(0, 0.06, 0.25, 0.07, 0.22)

def carrier_c(m):  # hive carrier: a spine lined with launch bays, a ring of hangars
    m.block(-0.14, 0.14, -0.14, 0.14, -1.4, 1.1, 'metal')                                         # spine
    m.egg(0.26, 0.22, 0.8, 1.4, 'hull', taper=0.4, mid=0.35)                                      # command head
    m.block(-0.16, 0.16, 0.12, 0.2, 1.05, 1.2, 'glass', (0.7, 0.5))
    for z in (-0.9, -0.45, 0.0, 0.45):
        for sd in (-1, 1):
            m.block(sd * 0.27 - 0.13, sd * 0.27 + 0.13, -0.12, 0.12, z - 0.17, z + 0.17, 'hull', over={1: 'void'})  # launch bays
            m.block(sd * 0.27 - 0.131, sd * 0.27 + 0.131, 0.09, 0.125, z - 0.05, z + 0.05, 'accent')
        m.block(-0.13, 0.13, 0.12, 0.2, z - 0.15, z + 0.15, 'hull')
    m.ring(-1.15, 0.36, 0.07, 10, 'hull', 0.09)                                                    # aft hangar ring
    m.turret(0, 0.2, 0.25, 0.07, 0.22)
    m.turret(0, 0.2, -0.65, 0.07, 0.22)
    for x, y in ((-0.12, -0.1), (0.12, -0.1), (-0.12, 0.1), (0.12, 0.1)): m.engine(x, y, -1.4, 0.07, 0.07, 0.12)

# ---------------------------------------------------------------- variants 4-6: three more designs per ship type (v0.49)
def xb(m, xa, xc, *a, **k):
    """block with the x-range in any order (mirrored parts)"""
    m.block(min(xa, xc), max(xa, xc), *a, **k)

# Small
def scout_d(m):    # ring-wing probe: an egg body inside an annular wing
    m.egg(0.1, 0.1, -0.45, 0.6, 'hull', taper=0.3, mid=0.55)
    m.block(-0.05, 0.05, 0.08, 0.13, 0.1, 0.35, 'glass', (0.6, 0.4))
    m.ring(-0.2, 0.27, 0.035, 14, 'hull', 0.1)                                                  # the ring wing
    m.ring(-0.2, 0.27, 0.037, 14, 'accent', 0.02)
    for a in (0, math.pi / 2, math.pi, 3 * math.pi / 2):                                       # struts
        cx, cy = 0.17 * math.cos(a), 0.17 * math.sin(a)
        m.block(cx - 0.015, cx + 0.015, cy - 0.015, cy + 0.015, -0.28, -0.12, 'metal')
    m.spike(0, -0.06, 0.55, 0.015, 0.25, 'metal')
    m.engine(0, 0, -0.45, 0.07, 0.07, 0.1)

def scout_e(m):    # outrigger skiff: a slim hull with two pods on long struts and a sensor mast
    m.block(-0.06, 0.06, -0.05, 0.06, -0.5, 0.3)
    m.block(-0.06, 0.06, -0.05, 0.06, 0.3, 0.6, 'hull', (0.25, 0.3))
    m.block(-0.045, 0.045, 0.06, 0.11, 0.05, 0.3, 'glass', (0.6, 0.4))
    for sd in (-1, 1):
        m.plate(sd, 0.05, -0.15, 0.0, 0.32, -0.2, -0.05, 0.0, 0.012, 'metal')                 # struts
        m.egg(0.045, 0.045, -0.4, 0.15, 'hull', x=sd * 0.34, taper=0.4)                          # pods
        xb(m, sd * 0.3, sd * 0.38, 0.03, 0.05, -0.3, 0.0, 'accent')
        m.engine(sd * 0.34, 0, -0.38, 0.035, 0.035, 0.08)
    m.block(-0.012, 0.012, 0.06, 0.32, -0.3, -0.26, 'metal')                                       # mast
    m.block(-0.07, 0.07, 0.3, 0.33, -0.31, -0.25, 'glass')
    m.engine(0, 0, -0.5, 0.05, 0.05, 0.08)

def scout_f(m):    # lantern drone: a cut gem with a glowing eye and four antenna spikes
    m.block(-0.24, 0.24, -0.24, 0.24, 0.0, 0.42, 'hull', (0.15, 0.15))                            # front pyramid
    m.block(-0.24, 0.24, -0.24, 0.24, 0.0, -0.4, 'hull', (0.2, 0.2))                              # back pyramid
    m.block(-0.08, 0.08, -0.08, 0.08, 0.3, 0.42, 'glass')
    m.block(-0.04, 0.04, -0.04, 0.04, 0.41, 0.45, 'glow')                                          # the eye
    m.ring(0.0, 0.24, 0.03, 10, 'accent', 0.035)
    for dx, dy in ((1, 1), (-1, 1), (1, -1), (-1, -1)):
        m.spike(dx * 0.14, dy * 0.14, 0.05, 0.02, 0.42, 'metal', up=dy * 0.18, out=dx * 0.18)
    m.engine(0, 0, -0.38, 0.07, 0.07, 0.14)

def fighter_d(m):  # crescent: wings that curve forward at the tips
    m.egg(0.12, 0.08, -0.5, 0.6, 'hull', taper=0.3, mid=0.4)
    m.block(-0.07, 0.07, 0.07, 0.14, 0.0, 0.35, 'glass', (0.6, 0.3), (0, -0.02))
    for sd in (-1, 1):
        m.plate(sd, 0.1, -0.35, -0.05, 0.4, -0.3, -0.05, 0.0, 0.016)                          # inner wing, swept back
        m.plate(sd, 0.4, -0.3, -0.05, 0.62, 0.05, 0.3, 0.0, 0.016)                             # outer wing, swept forward
        m.gunpod(sd * 0.62, 0, 0.05, 0.3, 0.03, 0.2, twin=False)
        xb(m, sd * 0.38, sd * 0.44, 0.0, 0.03, -0.3, -0.05, 'accent')
        m.engine(sd * 0.08, -0.01, -0.5, 0.05, 0.05, 0.14)
    m.fin(0, 0.07, 0.25, -0.5, -0.25)

def fighter_e(m):  # canard dart: a long needle, small canards up front, a big delta at the back
    m.block(-0.08, 0.08, -0.06, 0.06, -0.6, 0.35)
    m.block(-0.08, 0.08, -0.06, 0.06, 0.35, 0.85, 'hull', (0.1, 0.2), (0, -0.02))
    m.block(-0.06, 0.06, 0.06, 0.13, 0.05, 0.4, 'glass', (0.5, 0.3), (0, -0.02))
    for sd in (-1, 1):
        m.plate(sd, 0.07, 0.35, 0.5, 0.22, 0.38, 0.45, 0.0, 0.012, 'accent')                   # canards
        m.plate(sd, 0.08, -0.6, 0.0, 0.48, -0.62, -0.45, -0.02, 0.016)                         # delta
        m.gunpod(sd * 0.12, -0.06, 0.0, 0.3, 0.03, 0.3, twin=False)
    m.fin(0, 0.06, 0.3, -0.6, -0.3, 0.018, 'hull', 0.4)
    m.engine(0, 0, -0.6, 0.08, 0.06, 0.16)

def fighter_f(m):  # tri-engine skimmer: a flat lens with three engines in a triangle
    m.block(-0.3, 0.3, -0.05, 0.05, -0.4, 0.15, 'hull', (0.5, 0.8))
    m.block(-0.3, 0.3, -0.05, 0.05, -0.4, -0.55, 'hull', (0.6, 0.8))
    m.block(-0.15, 0.15, -0.05, 0.05, 0.15, 0.55, 'hull', (0.2, 0.6))
    m.egg(0.09, 0.07, -0.15, 0.3, 'glass', y=0.07, taper=0.4)
    for sd in (-1, 1):
        m.gunpod(sd * 0.22, 0, 0.0, 0.25, 0.03, 0.25, twin=False)
        xb(m, sd * 0.26, sd * 0.31, 0.04, 0.06, -0.4, -0.1, 'accent')
        m.engine(sd * 0.16, -0.04, -0.55, 0.06, 0.05, 0.1)
    m.engine(0, 0.06, -0.55, 0.06, 0.05, 0.1)

def heavy_d(m):    # brick gunship: armoured box, quad engines, chin cannon
    m.block(-0.22, 0.22, -0.14, 0.12, -0.5, 0.35)
    m.block(-0.22, 0.22, -0.14, 0.12, 0.35, 0.5, 'hull', (0.8, 0.6), (0, -0.02))
    m.block(-0.12, 0.12, 0.1, 0.16, 0.3, 0.46, 'glass', (0.8, 0.5))
    for z in (-0.3, -0.05, 0.2):                                                                     # armour bands
        m.block(-0.235, 0.235, -0.15, 0.13, z, z + 0.06, 'metal')
    m.gunpod(0, -0.17, 0.2, 0.45, 0.05, 0.35)
    m.turret(0, 0.12, -0.15, 0.07, 0.2)
    for sd in (-1, 1):
        for y in (-0.07, 0.06): m.engine(sd * 0.12, y, -0.5, 0.06, 0.05, 0.12)
        xb(m, sd * 0.22, sd * 0.3, -0.05, 0.05, -0.45, -0.1, 'accent')

def heavy_e(m):    # trident: three prongs, each a gun barrel, around a cockpit
    m.egg(0.14, 0.1, -0.5, 0.3, 'hull', taper=0.5, mid=0.5)
    m.block(-0.08, 0.08, 0.08, 0.15, -0.1, 0.2, 'glass', (0.7, 0.4))
    m.block(-0.04, 0.04, -0.04, 0.04, 0.25, 0.85, 'metal', (0.4, 0.4))                             # centre prong
    for sd in (-1, 1):
        m.plate(sd, 0.1, -0.2, 0.15, 0.3, -0.05, 0.25, 0.0, 0.02)
        m.block(sd * 0.3 - 0.04, sd * 0.3 + 0.04, -0.04, 0.04, 0.05, 0.7, 'metal', (0.4, 0.4))   # side prongs
        xb(m, sd * 0.26, sd * 0.34, 0.03, 0.06, 0.0, 0.25, 'accent')
        m.engine(sd * 0.1, 0, -0.5, 0.06, 0.06, 0.14)
        m.fin(sd * 0.14, 0.06, 0.22, -0.5, -0.3)

def heavy_f(m):    # carapace beetle: a low dome split into wing covers, mandible guns
    m.egg(0.3, 0.13, -0.5, 0.35, 'hull', y=0.02, taper=0.5, mid=0.45)                              # carapace
    m.block(-0.012, 0.012, 0.1, 0.16, -0.45, 0.25, 'void')                                          # the split
    m.block(-0.14, 0.14, -0.1, 0.0, -0.4, 0.45, 'metal', (0.7, 0.8))                                # belly
    m.block(-0.08, 0.08, -0.02, 0.06, 0.35, 0.5, 'glass', (0.8, 0.6))
    for sd in (-1, 1):
        m.block(sd * 0.15 - 0.03, sd * 0.15 + 0.03, -0.05, 0.02, 0.35, 0.65, 'metal', (0.4, 0.4), (-sd * 0.05, 0))  # mandibles
        xb(m, sd * 0.18, sd * 0.28, 0.08, 0.11, -0.3, 0.1, 'accent')
        m.engine(sd * 0.12, -0.04, -0.5, 0.06, 0.05, 0.12)

# Medium
def corvette_d(m): # stepped ziggurat with side sponsons
    m.block(-0.32, 0.32, -0.14, 0.04, -0.75, 0.55, 'hull', (0.7, 0.8))
    m.block(-0.32, 0.32, -0.14, 0.04, 0.55, 0.8, 'hull', (0.3, 0.5), (0, -0.03))
    m.block(-0.22, 0.22, 0.04, 0.14, -0.6, 0.3, 'hull', (0.8, 1))
    m.block(-0.13, 0.13, 0.14, 0.24, -0.45, 0.0, 'hull', (0.8, 1))
    m.block(-0.1, 0.1, 0.18, 0.23, 0.0, 0.03, 'glass')
    m.turret(0, 0.14, 0.2, 0.065, 0.22)
    for sd in (-1, 1):
        m.egg(0.07, 0.07, -0.55, 0.25, 'metal', x=sd * 0.38, y=-0.06, taper=0.5)                 # sponsons
        m.gunpod(sd * 0.38, -0.06, 0.2, 0.35, 0.04, 0.22)
        xb(m, sd * 0.3, sd * 0.33, -0.1, 0.02, -0.7, 0.4, 'accent')
        m.engine(sd * 0.16, -0.05, -0.75, 0.08, 0.07, 0.12)

def corvette_e(m): # sensor catamaran: two pontoons and a big array slung between them
    for sd in (-1, 1):
        x = sd * 0.3
        m.egg(0.1, 0.1, -0.8, 0.75, 'hull', x=x, taper=0.35, mid=0.55)
        m.block(x - 0.03, x + 0.03, 0.08, 0.11, -0.5, 0.4, 'accent')
        m.engine(x, 0, -0.8, 0.07, 0.07, 0.12)
    for z in (-0.4, 0.3): m.block(-0.3, 0.3, -0.03, 0.03, z - 0.06, z + 0.06, 'metal')
    m.block(-0.2, 0.2, -0.02, 0.02, -0.3, 0.2, 'glass')                                            # the array
    m.block(-0.08, 0.08, 0.02, 0.18, -0.15, 0.1, 'hull', (0.8, 1))
    m.block(-0.06, 0.06, 0.13, 0.17, 0.1, 0.12, 'glass')
    m.egg(0.12, 0.05, 0.25, 0.55, 'metal', y=-0.05, taper=0.5)                                       # forward dish
    m.turret(0, 0.18, -0.05, 0.06, 0.2)

def corvette_f(m): # tusker: two great forward tusks and an engine block
    m.block(-0.22, 0.22, -0.13, 0.12, -0.7, 0.35, 'hull', (0.8, 0.85))
    m.block(-0.22, 0.22, -0.13, 0.12, 0.35, 0.6, 'hull', (0.4, 0.5))
    m.block(-0.1, 0.1, 0.12, 0.2, -0.1, 0.25, 'glass', (0.8, 0.5))
    for sd in (-1, 1):
        m.block(sd * 0.22 - 0.06, sd * 0.22 + 0.06, -0.12, -0.0, 0.0, 0.5, 'metal')                    # tusk roots
        m.spike(sd * 0.24, -0.06, 0.5, 0.055, 0.55, 'accent', up=0.04, out=-sd * 0.05)                # tusks
        m.plate(sd, 0.2, -0.7, -0.4, 0.42, -0.75, -0.6, 0.0, 0.014, 'metal', ty=-0.1)
    m.turret(0, 0.12, -0.35, 0.07, 0.22)
    m.block(-0.26, 0.26, -0.16, 0.15, -0.92, -0.7, 'metal')
    for x in (-0.13, 0.13): m.engine(x, -0.01, -0.92, 0.08, 0.09, 0.12)

def frigate_d(m):  # container hauler: a spine stacked with modules, guns on top
    m.block(-0.07, 0.07, -0.07, 0.07, -1.0, 0.75, 'metal')
    m.block(-0.2, 0.2, -0.12, 0.14, 0.7, 1.0, 'hull', (0.7, 0.7))
    m.block(-0.12, 0.12, 0.1, 0.18, 0.75, 0.92, 'glass', (0.8, 0.6))
    for i, z in enumerate((-0.6, -0.3, 0.0, 0.3)):
        for sd in (-1, 1):
            m.block(sd * 0.15 - 0.12, sd * 0.15 + 0.12, -0.11, 0.11, z - 0.12, z + 0.12, 'hull' if (i + (sd > 0)) % 2 else 'metal')
        m.block(-0.28, 0.28, 0.105, 0.125, z - 0.02, z + 0.02, 'accent')
    m.turret(0, 0.11, 0.45, 0.07, 0.24)
    m.turret(0, 0.11, -0.8, 0.065, 0.2)
    m.block(-0.011, 0.011, 0.14, 0.42, 0.82, 0.85, 'metal')
    for x in (-0.12, 0.12): m.engine(x, 0, -1.0, 0.08, 0.08, 0.14)

def frigate_e(m):  # radiator-sail frigate: a slim hull under tall dorsal and ventral sails
    m.egg(0.16, 0.14, -0.95, 0.95, 'hull', taper=0.3, mid=0.55)
    m.block(-0.1, 0.1, 0.1, 0.18, 0.5, 0.75, 'glass', (0.7, 0.5))
    m.fin(0, 0.12, 0.62, -0.7, 0.2, 0.02, 'accent', 0.6)                                            # dorsal sail
    m.block(-0.02, 0.02, -0.62, -0.12, -0.7, 0.1, 'accent', (1, 0.6), (0, 0.1))                     # ventral sail
    for z in (-0.4, -0.1): m.block(-0.022, 0.022, 0.15, 0.55, z, z + 0.03, 'metal')                 # sail ribs
    for sd in (-1, 1):
        m.turret(sd * 0.12, 0.08, 0.3, 0.065, 0.22)
        m.plate(sd, 0.14, -0.9, -0.55, 0.36, -0.95, -0.75, 0.0, 0.015)
    m.engine(0, 0, -0.95, 0.12, 0.1, 0.16)

def frigate_f(m):  # warp-ring frigate: a hull threaded through a great ring up front
    m.block(-0.13, 0.13, -0.11, 0.11, -0.95, 0.5, 'hull', (0.8, 0.8))
    m.block(-0.13, 0.13, -0.11, 0.11, 0.5, 0.85, 'hull', (0.3, 0.4))
    m.block(-0.08, 0.08, 0.1, 0.17, 0.1, 0.4, 'glass', (0.7, 0.5))
    m.ring(0.45, 0.42, 0.06, 18, 'metal', 0.05)                                                     # the warp ring
    m.ring(0.45, 0.42, 0.062, 18, 'accent', 0.015)
    for a in (math.pi / 4, 3 * math.pi / 4, 5 * math.pi / 4, 7 * math.pi / 4):
        cx, cy = 0.27 * math.cos(a), 0.27 * math.sin(a)
        m.block(cx - 0.03, cx + 0.03, cy - 0.03, cy + 0.03, 0.4, 0.5, 'metal')
    m.turret(0, 0.11, -0.3, 0.07, 0.24)
    for sd in (-1, 1): m.plate(sd, 0.12, -0.9, -0.5, 0.4, -0.95, -0.7, 0.0, 0.016, 'hull', ty=0.12)
    for x in (-0.07, 0.07): m.engine(x, 0, -0.95, 0.06, 0.08, 0.14)

def gunboat_d(m):  # twin rails: two long rail barrels with the ship at their back
    m.block(-0.28, 0.28, -0.14, 0.12, -0.85, -0.15, 'hull', (0.85, 0.9))
    m.block(-0.12, 0.12, 0.12, 0.24, -0.7, -0.3, 'hull', (0.8, 1))
    m.block(-0.1, 0.1, 0.18, 0.23, -0.3, -0.27, 'glass')
    for sd in (-1, 1):
        x = sd * 0.13
        m.block(x - 0.05, x + 0.05, -0.05, 0.05, -0.15, 1.0, 'metal')                                # rails
        for z in (0.1, 0.4, 0.7): m.block(x - 0.07, x + 0.07, -0.07, 0.07, z - 0.04, z + 0.04, 'accent')
        m.block(x - 0.025, x + 0.025, -0.025, 0.025, 1.0, 1.04, 'glow')
        m.plate(sd, 0.28, -0.8, -0.5, 0.5, -0.85, -0.65, 0.0, 0.014, 'metal', ty=-0.08)
        m.engine(sd * 0.15, -0.02, -0.85, 0.09, 0.08, 0.14)
    m.block(-0.16, 0.16, -0.07, 0.07, 0.25, 0.32, 'metal')                                           # rail brace

def gunboat_e(m):  # turtle: a broad armoured shell bristling with small turrets
    m.egg(0.42, 0.18, -0.75, 0.7, 'hull', y=0.0, taper=0.55, mid=0.45)
    m.block(-0.3, 0.3, -0.18, -0.06, -0.65, 0.6, 'metal', (0.7, 1))
    m.block(-0.1, 0.1, 0.12, 0.2, 0.35, 0.55, 'glass', (0.8, 0.5))
    for z, x in ((0.15, 0.0), (-0.2, 0.2), (-0.2, -0.2), (-0.5, 0.0)): m.turret(x, 0.15, z, 0.06, 0.2)
    for sd in (-1, 1):
        xb(m, sd * 0.36, sd * 0.43, -0.04, 0.04, -0.5, 0.3, 'accent')
        m.engine(sd * 0.18, -0.05, -0.75, 0.09, 0.07, 0.12)
    m.engine(0, -0.05, -0.75, 0.07, 0.07, 0.12)

def gunboat_f(m):  # missile barge: a long block covered in launch cells
    m.block(-0.24, 0.24, -0.14, 0.12, -0.85, 0.6)
    m.block(-0.24, 0.24, -0.14, 0.12, 0.6, 0.85, 'hull', (0.5, 0.6), (0, -0.02))
    for z in (-0.6, -0.35, -0.1, 0.15, 0.4):
        for x in (-0.12, 0.0, 0.12):
            m.block(x - 0.045, x + 0.045, 0.12, 0.14, z - 0.08, z + 0.08, 'metal', over={3: 'void'})  # launch cells
    m.block(-0.08, 0.08, 0.12, 0.24, 0.6, 0.75, 'hull', (0.8, 0.8))
    m.block(-0.07, 0.07, 0.18, 0.23, 0.75, 0.78, 'glass')
    for sd in (-1, 1):
        xb(m, sd * 0.24, sd * 0.28, -0.12, 0.1, -0.8, 0.55, 'accent')
        m.block(sd * 0.18 - 0.02, sd * 0.18 + 0.02, -0.38, -0.14, -0.85, -0.5, 'metal', (1, 0.5), (0, 0.06))
        m.engine(sd * 0.13, -0.02, -0.85, 0.08, 0.08, 0.14)

# Large
def destroyer_d(m):  # outrigger trident: a central hull and two forward outriggers
    m.block(-0.2, 0.2, -0.14, 0.12, -1.4, 0.9, 'hull', (0.8, 0.9))
    m.block(-0.2, 0.2, -0.14, 0.12, 0.9, 1.4, 'hull', (0.15, 0.3), (0, -0.03))
    m.block(-0.12, 0.12, 0.12, 0.26, -0.7, -0.3, 'hull', (0.8, 1))
    m.block(-0.1, 0.1, 0.2, 0.25, -0.3, -0.27, 'glass')
    for z in (0.5, 0.1): m.turret(0, 0.12, z, 0.1, 0.32)
    for sd in (-1, 1):
        x = sd * 0.62
        m.plate(sd, 0.18, -0.5, -0.1, 0.6, -0.4, 0.0, 0.0, 0.03)                                 # arms
        m.egg(0.11, 0.1, -0.7, 1.1, 'hull', x=x, taper=0.3, mid=0.6)                              # outriggers
        m.gunpod(x, 0.08, 0.6, 0.95, 0.045, 0.35)
        xb(m, x - 0.03, x + 0.03, 0.08, 0.11, -0.6, 0.5, 'accent')
        m.engine(x, 0, -0.7, 0.07, 0.07, 0.12)
    for x in (-0.1, 0.1): m.engine(x, -0.01, -1.4, 0.08, 0.09, 0.14)

def destroyer_e(m):  # nacelle stiletto: a slim blade with two big engine nacelles on short wings
    m.block(-0.16, 0.16, -0.1, 0.1, -1.3, 0.8, 'hull', (0.8, 0.9))
    m.block(-0.16, 0.16, -0.1, 0.1, 0.8, 1.55, 'hull', (0.05, 0.2), (0, -0.02))
    m.block(-0.1, 0.1, 0.1, 0.18, 0.2, 0.6, 'glass', (0.6, 0.5))
    m.turret(0, 0.1, -0.1, 0.09, 0.3)
    m.turret(0, 0.1, -0.6, 0.08, 0.26)
    for sd in (-1, 1):
        x = sd * 0.55
        m.plate(sd, 0.14, -0.9, -0.4, 0.5, -0.8, -0.45, 0.0, 0.03)
        m.egg(0.13, 0.13, -1.35, -0.1, 'metal', x=x, taper=0.6, mid=0.4)                          # nacelles
        m.ring(-0.6, 0.135, 0.03, 10, 'accent', 0.03, x=x)
        m.engine(x, 0, -1.35, 0.1, 0.1, 0.12)
    m.engine(0, 0, -1.3, 0.08, 0.07, 0.12)

def destroyer_f(m):  # monolith: a tall black slab with a glowing seam
    m.block(-0.13, 0.13, -0.55, 0.55, -1.2, 1.0, 'hull', (0.8, 0.85))
    m.block(-0.13, 0.13, -0.55, 0.55, 1.0, 1.35, 'hull', (0.4, 0.3))
    m.block(-0.135, 0.135, -0.02, 0.02, -1.15, 1.3, 'glow')                                          # the seam
    m.block(-0.14, 0.14, 0.3, 0.45, 0.6, 0.9, 'glass')
    for sd in (-1, 1):
        for z, y in ((0.6, 0.28), (0.0, -0.28), (-0.6, 0.28)):
            m.gunpod(sd * 0.18, y, z - 0.1, z + 0.15, 0.05, 0.25)
        xb(m, sd * 0.13, sd * 0.16, -0.5, 0.5, -1.2, -1.0, 'accent')
    for y in (-0.3, 0.0, 0.3): m.engine(0, y, -1.2, 0.09, 0.1, 0.12)

def battleship_d(m):  # fortress: a vast block with a tower at every corner and a central keep
    m.block(-0.55, 0.55, -0.22, 0.12, -1.3, 1.0)
    m.block(-0.55, 0.55, -0.22, 0.12, 1.0, 1.4, 'hull', (0.5, 0.6), (0, -0.03))
    for sx in (-1, 1):
        for z in (-1.1, 0.75):
            x = sx * 0.45
            m.block(x - 0.11, x + 0.11, 0.12, 0.5, z - 0.11, z + 0.11, 'hull', (0.8, 1))             # corner towers
            m.block(x - 0.12, x + 0.12, 0.44, 0.5, z - 0.12, z + 0.12, 'accent')
            m.turret(x, 0.5, z, 0.06, 0.18)
        for z in (-0.6, -0.2, 0.2): m.turret(sx * 0.42, 0.12, z, 0.08, 0.26)
    m.block(-0.22, 0.22, 0.12, 0.42, -0.55, 0.1, 'hull', (0.85, 1))                                  # keep
    m.block(-0.14, 0.14, 0.42, 0.62, -0.4, -0.05, 'hull', (0.8, 1))
    m.block(-0.12, 0.12, 0.54, 0.6, -0.05, -0.02, 'glass')
    m.block(-0.012, 0.012, 0.62, 0.95, -0.25, -0.22, 'metal')
    m.block(-0.58, 0.58, -0.26, 0.16, -1.55, -1.3, 'metal')
    for x in (-0.36, -0.12, 0.12, 0.36): m.engine(x, -0.05, -1.55, 0.09, 0.1, 0.12)

def battleship_e(m):  # broadside hammer: a long hull, a hammer prow and stepped gun decks along both flanks
    m.block(-0.3, 0.3, -0.2, 0.16, -1.5, 0.8)
    m.block(-0.62, 0.62, -0.22, 0.18, 0.8, 1.25, 'hull', (0.85, 0.85))                                # hammer prow
    m.block(-0.63, 0.63, 0.1, 0.16, 0.95, 1.1, 'accent')
    m.block(-0.15, 0.15, 0.18, 0.3, 0.85, 1.15, 'glass', (0.8, 0.6))
    for sd in (-1, 1):
        for i, z in enumerate((-1.1, -0.7, -0.3, 0.1, 0.5)):
            xb(m, sd * 0.3, sd * 0.44, -0.14, 0.06 + 0.02 * (i % 2), z - 0.16, z + 0.16, 'hull')    # gun decks
            m.turret(sd * 0.38, 0.06 + 0.02 * (i % 2), z, 0.065, 0.2)
        m.gunpod(sd * 0.5, -0.05, 1.0, 1.25, 0.05, 0.3)
    m.block(-0.18, 0.18, 0.16, 0.38, -1.25, -0.7, 'hull', (0.8, 1))
    m.block(-0.15, 0.15, 0.3, 0.36, -0.7, -0.67, 'glass')
    m.block(-0.34, 0.34, -0.24, 0.2, -1.7, -1.5, 'metal')
    for x in (-0.2, 0, 0.2): m.engine(x, -0.02, -1.7, 0.09, 0.11, 0.12)

def battleship_f(m):  # ring-cannon: two great rings around a spinal gun the length of the ship
    m.block(-0.32, 0.32, -0.22, 0.2, -1.5, -0.3)
    m.block(-0.22, 0.22, -0.16, 0.15, -0.3, 0.4, 'hull', (0.8, 0.85))
    m.block(-0.08, 0.08, -0.07, 0.07, 0.4, 1.6, 'metal')                                              # spinal gun
    m.block(-0.04, 0.04, -0.04, 0.04, 1.6, 1.65, 'glow')
    for z in (0.75, 1.25):
        m.ring(z, 0.38, 0.06, 18, 'hull', 0.07)                                                       # the rings
        m.ring(z, 0.38, 0.062, 18, 'accent', 0.02)
        for a in (0, math.pi / 2, math.pi, 3 * math.pi / 2):
            cx, cy = 0.22 * math.cos(a), 0.22 * math.sin(a)
            m.block(cx - 0.025, cx + 0.025, cy - 0.025, cy + 0.025, z - 0.04, z + 0.04, 'metal')
    m.block(-0.18, 0.18, 0.2, 0.42, -1.2, -0.6, 'hull', (0.8, 1))
    m.block(-0.15, 0.15, 0.34, 0.4, -0.6, -0.57, 'glass')
    for sd in (-1, 1):
        m.turret(sd * 0.22, 0.2, -0.2, 0.08, 0.26)
        m.plate(sd, 0.32, -1.45, -0.7, 0.75, -1.55, -1.2, 0.0, 0.02, 'metal', ty=0.1)
    m.block(-0.35, 0.35, -0.25, 0.23, -1.7, -1.5, 'metal')
    for x, y in ((-0.18, -0.1), (0.18, -0.1), (-0.18, 0.1), (0.18, 0.1)): m.engine(x, y, -1.7, 0.09, 0.08, 0.12)

def carrier_d(m):  # flat-top: a long flight deck with an island tower on one side
    m.block(-0.45, 0.45, -0.25, 0.06, -1.35, 1.2, 'hull', (0.9, 1))
    m.block(-0.45, 0.45, -0.25, 0.06, 1.2, 1.4, 'hull', (0.7, 0.7))
    m.block(-0.3, 0.3, -0.2, 0.0, 1.25, 1.41, 'void')                                                  # bow hangar
    m.block(-0.4, 0.4, 0.06, 0.08, -1.2, 1.15, 'metal')                                                # the deck
    for z in (-0.8, -0.2, 0.4, 1.0): m.block(-0.02, 0.02, 0.08, 0.09, z, z + 0.35, 'accent')            # deck markings
    m.block(0.22, 0.4, 0.08, 0.42, -0.6, -0.1, 'hull', (0.9, 1))                                       # island
    m.block(0.24, 0.38, 0.32, 0.38, -0.1, -0.07, 'glass')
    m.block(0.3, 0.32, 0.42, 0.65, -0.4, -0.37, 'metal')
    m.turret(-0.3, 0.08, -1.0, 0.065, 0.2)
    m.turret(0.3, 0.08, 0.7, 0.065, 0.2)
    for x in (-0.28, -0.1, 0.1, 0.28): m.engine(x, -0.1, -1.35, 0.07, 0.1, 0.12)

def carrier_e(m):  # saucer mothership: a wide disc with bays around the rim and a tall command spire
    m.egg(0.85, 0.16, -0.95, 0.95, 'hull', taper=0.6, mid=0.5)                                         # saucer
    m.egg(0.5, 0.12, -0.6, 0.6, 'metal', y=-0.12, taper=0.6, mid=0.5)                                  # belly
    for a in range(8):
        ang = 2 * math.pi * a / 8 + math.pi / 8
        cx, cz = 0.62 * math.sin(ang), 0.62 * math.cos(ang)
        m.block(cx - 0.1, cx + 0.1, 0.05, 0.13, cz - 0.1, cz + 0.1, 'metal', over={3: 'void'})        # rim bays
    m.block(-0.14, 0.14, 0.12, 0.45, -0.25, 0.1, 'hull', (0.6, 1))                                     # spire
    m.block(-0.1, 0.1, 0.34, 0.42, 0.1, 0.13, 'glass')
    m.block(-0.012, 0.012, 0.45, 0.75, -0.1, -0.07, 'metal')
    m.block(-0.86, 0.86, -0.01, 0.01, -0.06, 0.06, 'accent')
    m.block(-0.01, 0.01, -0.01, 0.17, -0.9, 0.9, 'accent')
    for x in (-0.3, 0.0, 0.3): m.engine(x, -0.05, -0.95, 0.08, 0.07, 0.12)

def carrier_f(m):  # drone tree: a spine with racks of drones hanging off its branches
    m.block(-0.11, 0.11, -0.11, 0.11, -1.45, 1.0, 'metal')
    m.block(-0.24, 0.24, -0.16, 0.18, 0.9, 1.4, 'hull', (0.5, 0.6))
    m.block(-0.14, 0.14, 0.12, 0.2, 1.05, 1.25, 'glass', (0.7, 0.5))
    for z in (-0.95, -0.45, 0.05, 0.55):
        for sd in (-1, 1):
            m.plate(sd, 0.1, z - 0.05, z + 0.05, 0.62, z - 0.1, z, 0.0, 0.02, 'metal', ty=0.12)        # branches
            for k, x in enumerate((0.3, 0.46, 0.62)):
                dx = sd * x
                m.block(dx - 0.05, dx + 0.05, 0.02 + k * 0.04, 0.07 + k * 0.04, z - 0.1, z + 0.08, 'hull', (0.3, 0.5))  # drones
            xb(m, sd * 0.62, sd * 0.66, 0.08, 0.16, z - 0.12, z + 0.02, 'accent')
    m.turret(0, 0.11, 0.3, 0.07, 0.22)
    m.block(-0.26, 0.26, -0.2, 0.2, -1.65, -1.45, 'metal')
    for x, y in ((-0.12, -0.1), (0.12, -0.1), (-0.12, 0.1), (0.12, 0.1)): m.engine(x, y, -1.65, 0.08, 0.08, 0.12)

# ---------------------------------------------------------------- variants 7-11: five more designs per ship type (v0.63)
# Small
def scout_g(m):    # stiletto: a forked nose with a glowing sensor core between the prongs
    m.block(-0.08, 0.08, -0.05, 0.05, -0.45, 0.15)
    for sd in (-1, 1):
        xb(m, sd * 0.03, sd * 0.09, -0.04, 0.04, 0.15, 0.62, 'hull', (0.3, 0.5), (sd * 0.01, -0.01))   # prongs
        xb(m, sd * 0.08, sd * 0.1, -0.02, 0.02, 0.1, 0.45, 'accent')
        m.plate(sd, 0.07, -0.42, -0.2, 0.26, -0.5, -0.38, 0.0, 0.012)
    m.block(-0.025, 0.025, -0.025, 0.025, 0.3, 0.42, 'glow')                                         # sensor core
    m.block(-0.05, 0.05, 0.05, 0.1, -0.15, 0.12, 'glass', (0.6, 0.4))
    m.fin(0, 0.05, 0.2, -0.45, -0.25)
    m.engine(0, 0, -0.45, 0.06, 0.045, 0.1)

def scout_h(m):    # moth: a slim body under two wide glass sails
    m.egg(0.07, 0.07, -0.45, 0.5, 'hull', taper=0.3, mid=0.5)
    m.block(-0.04, 0.04, 0.06, 0.1, 0.1, 0.3, 'glass', (0.6, 0.4))
    for sd in (-1, 1):
        m.plate(sd, 0.06, -0.25, 0.2, 0.45, -0.35, 0.05, 0.06, 0.01, 'glass', ty=0.14)                 # sails
        m.plate(sd, 0.06, -0.26, -0.22, 0.46, -0.36, -0.32, 0.061, 0.012, 'accent', ty=0.141)          # sail edge
        m.spike(sd * 0.03, 0.04, 0.42, 0.01, 0.22, 'metal', 0.04, sd * 0.08)                            # feelers
    m.engine(0, 0, -0.45, 0.05, 0.05, 0.08)

def scout_i(m):    # kite: a diamond sensor sail on a short body, trailing a tail of beads
    m.block(-0.06, 0.06, -0.05, 0.05, -0.3, 0.3)
    m.block(-0.06, 0.06, -0.05, 0.05, 0.3, 0.5, 'hull', (0.2, 0.3))
    m.block(-0.04, 0.04, 0.05, 0.09, 0.05, 0.28, 'glass', (0.6, 0.4))
    for sd in (-1, 1):
        m.plate(sd, 0.05, -0.15, 0.3, 0.3, 0.05, 0.1, 0.02, 0.01, 'glass')                                  # the sail, front half
        m.plate(sd, 0.05, -0.2, -0.15, 0.3, 0.05, 0.1, 0.02, 0.01, 'glass')                                 # back half
        m.plate(sd, 0.28, 0.04, 0.11, 0.33, 0.06, 0.09, 0.021, 0.012, 'accent')                              # sail tips
    for k, z in enumerate((-0.42, -0.55, -0.66)): m.block(-0.03 + k * 0.005, 0.03 - k * 0.005, -0.03, 0.03, z - 0.04, z + 0.04, 'accent' if k % 2 else 'metal')   # tail beads
    m.engine(0, 0, -0.3, 0.05, 0.045, 0.08)

def scout_j(m):    # courier: a stubby delta with two drop tanks and a long-range dish
    m.block(-0.1, 0.1, -0.05, 0.05, -0.4, 0.2)
    m.block(-0.1, 0.1, -0.05, 0.05, 0.2, 0.5, 'hull', (0.3, 0.4), (0, -0.02))
    m.block(-0.06, 0.06, 0.05, 0.11, -0.05, 0.25, 'glass', (0.6, 0.35))
    for sd in (-1, 1):
        m.plate(sd, 0.09, -0.4, 0.1, 0.34, -0.42, -0.3, 0.0, 0.014)
        m.egg(0.035, 0.035, -0.35, 0.05, 'metal', x=sd * 0.2, y=-0.06, taper=0.4)                    # drop tanks
        xb(m, sd * 0.31, sd * 0.36, -0.01, 0.02, -0.42, -0.3, 'accent')
    m.block(-0.08, 0.08, 0.08, 0.16, -0.35, -0.3, 'metal', (1.4, 1.4))                                # dish
    m.block(-0.02, 0.02, 0.05, 0.1, -0.33, -0.3, 'metal')
    m.engine(0, 0, -0.4, 0.07, 0.045, 0.1)

def scout_k(m):    # tri-fin needle: three fins at 120 degrees and a lance twice its length
    m.block(-0.06, 0.06, -0.06, 0.06, -0.45, 0.25)
    m.block(-0.06, 0.06, -0.06, 0.06, 0.25, 0.5, 'hull', (0.2, 0.2))
    m.block(-0.04, 0.04, 0.05, 0.09, 0.0, 0.25, 'glass', (0.6, 0.4))
    m.fin(0, 0.06, 0.26, -0.45, -0.15, 0.015, 'hull', 0.4)
    for sd in (-1, 1):
        m.plate(sd, 0.05, -0.45, -0.15, 0.22, -0.5, -0.35, -0.03, 0.012, 'hull', ty=-0.16)             # lower fins
        m.plate(sd, 0.2, -0.5, -0.42, 0.23, -0.5, -0.44, -0.15, 0.014, 'accent', ty=-0.17)
    m.block(-0.01, 0.01, -0.01, 0.01, 0.5, 0.75, 'metal')                                              # lance
    m.block(-0.02, 0.02, -0.02, 0.02, 0.74, 0.78, 'glow')
    m.engine(0, 0, -0.45, 0.055, 0.055, 0.1)

def fighter_g(m):  # talon: forward-swept wings ending in hooked claws
    m.block(-0.12, 0.12, -0.07, 0.07, -0.55, 0.2)
    m.block(-0.12, 0.12, -0.07, 0.07, 0.2, 0.65, 'hull', (0.25, 0.4), (0, -0.02))
    m.block(-0.07, 0.07, 0.07, 0.15, -0.05, 0.3, 'glass', (0.6, 0.35), (0, -0.02))
    for sd in (-1, 1):
        m.plate(sd, 0.11, -0.4, -0.1, 0.55, -0.05, 0.2, 0.0, 0.018)                                    # forward sweep
        m.spike(sd * 0.55, 0.0, 0.1, 0.03, 0.22, 'metal', -0.04, -sd * 0.08)                          # claws
        m.spike(sd * 0.5, 0.0, 0.05, 0.025, 0.18, 'accent', -0.05, -sd * 0.04)
        m.gunpod(sd * 0.3, -0.03, -0.15, 0.1, 0.035, 0.22, twin=False)
        m.engine(sd * 0.08, 0, -0.55, 0.06, 0.06, 0.15)
        m.fin(sd * 0.1, 0.07, 0.22, -0.55, -0.32)

def fighter_h(m):  # twin boom: a central pod between two engine booms joined by one wing
    m.egg(0.1, 0.09, -0.25, 0.55, 'hull', taper=0.35, mid=0.45)
    m.block(-0.065, 0.065, 0.06, 0.14, 0.05, 0.35, 'glass', (0.6, 0.35))
    m.block(-0.55, 0.55, -0.015, 0.015, -0.25, 0.0)                                                    # main wing
    for sd in (-1, 1):
        x = sd * 0.3
        m.block(x - 0.06, x + 0.06, -0.06, 0.06, -0.65, 0.3, 'hull', (0.5, 0.5))                      # booms
        m.block(x - 0.062, x + 0.062, 0.03, 0.05, -0.4, 0.1, 'accent')
        m.fin(x, 0.06, 0.24, -0.65, -0.45)
        m.engine(x, 0, -0.65, 0.05, 0.05, 0.1)
        m.gunpod(sd * 0.52, 0, -0.2, 0.05, 0.03, 0.2, twin=False)
    m.block(-0.3, 0.3, 0.2, 0.23, -0.65, -0.5, 'hull')                                                 # tail plane

def fighter_i(m):  # bat-wing: a scalloped wing with three trailing points and two ear fins
    m.block(-0.1, 0.1, -0.06, 0.06, -0.5, 0.2)
    m.block(-0.1, 0.1, -0.06, 0.06, 0.2, 0.55, 'hull', (0.3, 0.4))
    m.block(-0.06, 0.06, 0.06, 0.13, -0.05, 0.25, 'glass', (0.6, 0.35))
    for sd in (-1, 1):
        for k, (tx, tz) in enumerate(((0.3, -0.5), (0.48, -0.42), (0.64, -0.3))):
            m.plate(sd, 0.09, -0.3 + k * 0.04, 0.15 - k * 0.05, tx, tz - 0.06, tz, 0.0, 0.015, 'hull' if k != 1 else 'accent')
        m.fin(sd * 0.07, 0.06, 0.24, 0.1, 0.3, 0.014, 'hull', 0.3)                                    # ears
        m.gunpod(sd * 0.16, -0.05, 0.0, 0.25, 0.03, 0.2, twin=False)
    m.engine(0, 0, -0.5, 0.08, 0.06, 0.14)

def fighter_j(m):  # box-wing: an upper and a lower wing joined at the tips by gun-carrying end plates
    m.block(-0.11, 0.11, -0.07, 0.07, -0.55, 0.25)
    m.block(-0.11, 0.11, -0.07, 0.07, 0.25, 0.65, 'hull', (0.25, 0.4), (0, -0.02))
    m.block(-0.07, 0.07, 0.07, 0.15, -0.05, 0.3, 'glass', (0.6, 0.35))
    for sd in (-1, 1):
        m.plate(sd, 0.1, -0.35, 0.05, 0.5, -0.45, -0.15, 0.12, 0.016, 'hull', ty=0.16)                       # upper wing
        m.plate(sd, 0.1, -0.4, 0.0, 0.5, -0.45, -0.15, -0.08, 0.016, 'hull', ty=-0.12)                       # lower wing
        xb(m, sd * 0.48, sd * 0.53, -0.13, 0.18, -0.48, -0.12, 'accent')                                     # end plates
        m.gunpod(sd * 0.505, 0.02, -0.2, -0.05, 0.03, 0.28, twin=False)
        m.block(min(sd * 0.1, sd * 0.13), max(sd * 0.1, sd * 0.13), 0.07, 0.13, -0.3, -0.05, 'metal')          # upper wing root
        m.engine(sd * 0.07, 0, -0.55, 0.05, 0.055, 0.14)

def fighter_k(m):  # scythe: long blade wings that sweep back and droop at the tips
    m.block(-0.11, 0.11, -0.07, 0.07, -0.55, 0.15)
    m.block(-0.11, 0.11, -0.07, 0.07, 0.15, 0.7, 'hull', (0.15, 0.3), (0, -0.03))
    m.block(-0.07, 0.07, 0.07, 0.15, -0.1, 0.25, 'glass', (0.6, 0.35))
    for sd in (-1, 1):
        m.plate(sd, 0.1, -0.3, 0.1, 0.42, -0.45, -0.25, 0.02, 0.016, 'hull', ty=-0.02)
        m.plate(sd, 0.42, -0.45, -0.25, 0.72, -0.75, -0.6, -0.02, 0.016, 'hull', ty=-0.16)           # drooping blade
        m.plate(sd, 0.42, -0.26, -0.24, 0.72, -0.61, -0.58, -0.02, 0.018, 'accent', ty=-0.16)
        m.engine(sd * 0.07, 0, -0.55, 0.05, 0.055, 0.15)
        m.gunpod(sd * 0.2, -0.04, -0.1, 0.15, 0.03, 0.25, twin=False)
    m.fin(0, 0.07, 0.28, -0.55, -0.3)

def heavy_g(m):    # hammer bomber: a broad flat hull, an open bomb bay and four engines
    m.block(-0.32, 0.32, -0.1, 0.07, -0.6, 0.3)
    m.block(-0.32, 0.32, -0.1, 0.07, 0.3, 0.55, 'hull', (0.8, 0.5), (0, -0.02))
    m.block(-0.18, 0.18, -0.12, -0.1, -0.35, 0.15, 'void')                                             # bomb bay
    m.block(-0.12, 0.12, 0.07, 0.16, -0.2, 0.25, 'hull', (0.8, 0.6))
    m.block(-0.08, 0.08, 0.1, 0.17, 0.15, 0.3, 'glass', (0.7, 0.4))
    m.block(-0.33, 0.33, 0.05, 0.08, -0.45, -0.35, 'accent')
    for sd in (-1, 1):
        m.plate(sd, 0.3, -0.5, -0.1, 0.55, -0.55, -0.35, 0.0, 0.02)
        m.turret(sd * 0.2, 0.07, -0.05, 0.05, 0.18)
        for x in (0.12, 0.26): m.engine(sd * x, -0.01, -0.6, 0.06, 0.06, 0.12)

def heavy_h(m):    # beetle: an armoured shell over the hull, mandible cannons in front
    m.egg(0.3, 0.12, -0.55, 0.45, 'metal', taper=0.6, mid=0.45)
    m.egg(0.32, 0.16, -0.5, 0.35, 'hull', y=0.06, taper=0.55, mid=0.4)                                 # shell
    m.block(-0.005, 0.005, 0.18, 0.23, -0.45, 0.25, 'accent')                                          # shell seam
    m.block(-0.08, 0.08, 0.03, 0.12, 0.3, 0.45, 'glass', (0.7, 0.5))
    for sd in (-1, 1):
        m.spike(sd * 0.18, -0.03, 0.3, 0.05, 0.4, 'metal', -0.02, -sd * 0.06)                       # mandibles
        m.gunpod(sd * 0.24, -0.06, 0.1, 0.4, 0.04, 0.22)
        m.engine(sd * 0.14, 0, -0.55, 0.07, 0.07, 0.14)
        xb(m, sd * 0.3, sd * 0.34, -0.04, 0.04, -0.4, 0.1, 'accent')

def heavy_i(m):    # tri-hull: a central cockpit hull and two bomb pods, braced by short wings
    m.block(-0.08, 0.08, -0.07, 0.07, -0.55, 0.3)
    m.block(-0.08, 0.08, -0.07, 0.07, 0.3, 0.6, 'hull', (0.3, 0.4))
    m.block(-0.055, 0.055, 0.07, 0.13, 0.05, 0.35, 'glass', (0.6, 0.35))
    for sd in (-1, 1):
        x = sd * 0.3
        m.egg(0.09, 0.09, -0.55, 0.4, 'hull', x=x, taper=0.4, mid=0.5)                                 # pods
        m.block(x - 0.092, x + 0.092, 0.02, 0.04, -0.3, 0.1, 'accent')
        m.block(min(0.08 * sd, x), max(0.08 * sd, x), -0.02, 0.02, -0.25, 0.05, 'metal')                # braces
        m.turret(x, 0.08, 0.05, 0.045, 0.16)
        m.engine(x, 0, -0.55, 0.06, 0.06, 0.12)
    m.engine(0, 0, -0.55, 0.05, 0.05, 0.1)

def heavy_j(m):    # rotary gunship: a tall-finned hull carrying two huge cannon pods
    m.block(-0.15, 0.15, -0.09, 0.09, -0.6, 0.25)
    m.block(-0.15, 0.15, -0.09, 0.09, 0.25, 0.55, 'hull', (0.5, 0.5))
    m.block(-0.09, 0.09, 0.09, 0.18, 0.0, 0.35, 'glass', (0.7, 0.4))
    m.fin(0, 0.09, 0.4, -0.6, -0.2, 0.02, 'hull', 0.35)
    m.block(-0.005, 0.005, 0.25, 0.32, -0.55, -0.35, 'accent')
    for sd in (-1, 1):
        x = sd * 0.32
        m.plate(sd, 0.14, -0.3, 0.0, 0.32, -0.25, -0.05, -0.02, 0.02)
        m.block(x - 0.08, x + 0.08, -0.1, 0.06, -0.35, 0.25, 'metal')                                   # cannon pods
        for bx, by in ((-0.03, -0.05), (0.03, -0.05), (-0.03, 0.01), (0.03, 0.01)):
            m.block(x + bx - 0.014, x + bx + 0.014, by - 0.014, by + 0.014, 0.25, 0.55, 'metal')        # rotary barrels
        m.engine(sd * 0.09, 0, -0.6, 0.06, 0.07, 0.12)

def heavy_k(m):    # manta bomber: one broad wing body with a long tail spike
    m.block(-0.12, 0.12, -0.08, 0.08, -0.45, 0.35, 'hull', (0.5, 0.6))
    m.block(-0.08, 0.08, 0.06, 0.13, 0.1, 0.33, 'glass', (0.6, 0.4))
    for sd in (-1, 1):
        m.plate(sd, 0.11, -0.4, 0.3, 0.62, -0.25, -0.05, 0.0, 0.03)                                    # broad wings
        m.plate(sd, 0.11, 0.25, 0.38, 0.22, 0.4, 0.5, -0.02, 0.025, 'hull')                           # head fins
        m.plate(sd, 0.4, -0.3, -0.1, 0.63, -0.26, -0.06, 0.031, 0.01, 'accent')
        m.gunpod(sd * 0.2, -0.06, -0.1, 0.3, 0.035, 0.25, twin=False)
        m.engine(sd * 0.08, 0, -0.45, 0.06, 0.06, 0.12)
    m.spike(0, 0, -0.45, 0.03, -0.45, 'metal')                                                         # tail spike

# Medium
def corvette_g(m): # shark: a tapering hull, a tall dorsal fin and gill slits
    m.egg(0.2, 0.13, -0.8, 0.8, 'hull', taper=0.3, mid=0.4)
    m.block(-0.2, 0.2, -0.13, 0.13, 0.75, 0.95, 'hull', (0.15, 0.3), (0, -0.05))
    m.block(-0.1, 0.1, 0.1, 0.17, 0.35, 0.65, 'glass', (0.6, 0.4))
    m.fin(0, 0.12, 0.5, -0.3, 0.15, 0.025, 'hull', 0.3)                                                 # dorsal fin
    m.fin(0, 0.3, 0.48, -0.25, -0.05, 0.027, 'accent', 0.4)
    for sd in (-1, 1):
        for z in (0.2, 0.3, 0.4): xb(m, sd * 0.17, sd * 0.215, -0.04, 0.06, z, z + 0.03, 'void')       # gills
        m.plate(sd, 0.15, -0.3, 0.1, 0.48, -0.35, -0.15, -0.05, 0.022, 'hull', ty=-0.12)              # pectoral fins
        m.plate(sd, 0.08, -0.85, -0.6, 0.35, -0.95, -0.8, 0.0, 0.02, 'hull', ty=0.12)                 # tail
        m.gunpod(sd * 0.12, -0.12, 0.3, 0.75, 0.04, 0.25)
        m.engine(sd * 0.08, 0, -0.8, 0.07, 0.07, 0.14)

def corvette_h(m): # trident: three forward prongs, guns between them
    m.block(-0.22, 0.22, -0.1, 0.08, -0.75, 0.25)
    for x, ln in ((-0.16, 0.75), (0.0, 0.95), (0.16, 0.75)):
        m.block(x - 0.05, x + 0.05, -0.07, 0.05, 0.25, ln, 'hull', (0.3, 0.5), (0, -0.01))             # prongs
        m.block(x - 0.052, x + 0.052, 0.03, 0.05, 0.25, ln - 0.25, 'accent')
    m.block(-0.14, 0.14, 0.08, 0.2, -0.45, 0.0, 'hull', (0.8, 1))
    m.block(-0.1, 0.1, 0.14, 0.19, 0.0, 0.03, 'glass')
    m.turret(0, 0.08, 0.15, 0.08, 0.26)
    for sd in (-1, 1):
        m.plate(sd, 0.2, -0.7, -0.3, 0.44, -0.8, -0.6, 0.0, 0.022)
        m.gunpod(sd * 0.08, -0.04, 0.3, 0.55, 0.025, 0.25, twin=False)
        m.engine(sd * 0.12, -0.01, -0.75, 0.08, 0.075, 0.14)

def corvette_i(m): # rail corvette: a railgun runs the whole length and past the bow, ringed by coils
    m.block(-0.17, 0.17, -0.12, 0.06, -0.7, 0.4)
    m.block(-0.17, 0.17, -0.12, 0.06, 0.4, 0.6, 'hull', (0.6, 0.6))
    m.block(-0.05, 0.05, 0.06, 0.14, -0.75, 1.05, 'metal')                                              # the rail
    for z in (-0.3, 0.0, 0.3, 0.6, 0.85): m.ring(z, 0.075, 0.025, 8, 'accent', 0.03, y=0.1)              # coils
    m.block(-0.03, 0.03, 0.08, 0.12, 1.03, 1.06, 'glow')
    m.block(-0.12, 0.12, 0.06, 0.2, -0.6, -0.35, 'hull', (0.8, 1))                                     # bridge
    m.block(-0.08, 0.08, 0.15, 0.19, -0.35, -0.32, 'glass')
    for sd in (-1, 1):
        m.plate(sd, 0.16, -0.7, -0.2, 0.5, -0.8, -0.5, -0.03, 0.022)
        xb(m, sd * 0.46, sd * 0.52, -0.06, -0.01, -0.82, -0.5, 'accent')
        xb(m, sd * 0.46, sd * 0.5, -0.05, -0.01, -0.5, -0.2, 'metal')
        m.engine(sd * 0.1, -0.03, -0.7, 0.07, 0.07, 0.14)

def corvette_j(m): # blockade runner: a blunt armoured bow and a cluster of six engines
    m.block(-0.22, 0.22, -0.12, 0.1, -0.5, 0.45)
    m.block(-0.22, 0.22, -0.12, 0.1, 0.45, 0.7, 'hull', (0.85, 0.7), (0, -0.02))
    m.block(-0.15, 0.15, 0.08, 0.14, 0.45, 0.62, 'glass', (0.8, 0.6))
    m.block(-0.23, 0.23, 0.08, 0.11, -0.2, 0.3, 'accent')
    m.block(-0.32, 0.32, -0.16, 0.14, -0.9, -0.5, 'metal')                                              # engine block
    for x in (-0.2, 0.0, 0.2):
        for y in (-0.07, 0.07): m.engine(x, y, -0.9, 0.07, 0.06, 0.1)
    m.turret(0, 0.1, 0.1, 0.07, 0.22)
    for sd in (-1, 1):
        m.fin(sd * 0.28, 0.14, 0.32, -0.9, -0.6)
        m.gunpod(sd * 0.25, -0.08, 0.0, 0.5, 0.04, 0.2)

def corvette_k(m): # raptor: a raised cockpit, a hooked prow and anhedral wings
    m.block(-0.18, 0.18, -0.1, 0.07, -0.75, 0.35)
    m.block(-0.18, 0.18, -0.1, 0.07, 0.35, 0.8, 'hull', (0.2, 0.35), (0, -0.07))                      # hooked prow
    m.block(-0.11, 0.11, 0.07, 0.24, 0.0, 0.45, 'hull', (0.7, 0.6), (0, -0.04))                         # raised neck
    m.block(-0.08, 0.08, 0.18, 0.25, 0.3, 0.48, 'glass', (0.7, 0.5))
    for sd in (-1, 1):
        m.plate(sd, 0.17, -0.6, -0.1, 0.58, -0.75, -0.45, -0.02, 0.022, 'hull', ty=-0.2)               # wings, drooping
        xb(m, sd * 0.54, sd * 0.6, -0.24, -0.18, -0.78, -0.45, 'accent')
        m.gunpod(sd * 0.36, -0.13, -0.5, -0.1, 0.035, 0.3, twin=False)
        m.engine(sd * 0.1, -0.01, -0.75, 0.075, 0.07, 0.15)
    m.fin(0, 0.07, 0.3, -0.75, -0.45)
    m.turret(0, 0.07, -0.25, 0.07, 0.2)

def frigate_g(m):  # ring frigate: the hull runs through a great ring of habitat modules
    m.block(-0.2, 0.2, -0.12, 0.1, -0.95, 0.45)
    m.block(-0.2, 0.2, -0.12, 0.1, 0.45, 0.95, 'hull', (0.3, 0.5), (0, -0.03))
    m.ring(-0.25, 0.48, 0.07, 18, 'hull', 0.1)
    m.ring(-0.25, 0.485, 0.072, 18, 'accent', 0.02)
    for a in (0, math.pi / 2, math.pi, 3 * math.pi / 2):
        cx, cy = 0.3 * math.cos(a), 0.3 * math.sin(a)
        m.block(cx - 0.025, cx + 0.025, cy - 0.025, cy + 0.025, -0.3, -0.2, 'metal')
    m.block(-0.12, 0.12, 0.1, 0.22, 0.05, 0.4, 'hull', (0.8, 1))
    m.block(-0.08, 0.08, 0.16, 0.21, 0.4, 0.43, 'glass')
    m.turret(0, 0.1, 0.65, 0.08, 0.26)
    m.turret(0, 0.1, -0.65, 0.07, 0.22)
    m.block(-0.24, 0.24, -0.14, 0.12, -1.1, -0.95, 'metal')
    for x in (-0.12, 0.12): m.engine(x, 0, -1.1, 0.08, 0.08, 0.12)

def frigate_h(m):  # arch catamaran: two hulls joined by a tall bridge arch
    for sd in (-1, 1):
        x = sd * 0.28
        m.block(x - 0.12, x + 0.12, -0.12, 0.06, -0.95, 0.5)
        m.block(x - 0.12, x + 0.12, -0.12, 0.06, 0.5, 0.95, 'hull', (0.3, 0.5), (0, -0.03))
        m.block(x - 0.122, x + 0.122, 0.04, 0.07, -0.6, 0.3, 'accent')
        m.turret(x, 0.06, 0.55, 0.07, 0.24)
        m.engine(x, -0.02, -0.95, 0.08, 0.07, 0.14)
        m.block(x - 0.05, x + 0.05, 0.06, 0.36, -0.3, -0.05, 'hull', (1, 1), (-sd * 0.08, 0))           # arch legs
    m.block(-0.26, 0.26, 0.32, 0.44, -0.32, -0.05, 'hull', (0.8, 1))                                    # bridge
    m.block(-0.18, 0.18, 0.37, 0.43, -0.05, -0.02, 'glass')
    m.block(-0.012, 0.012, 0.44, 0.62, -0.25, -0.21, 'metal')
    m.block(-0.16, 0.16, -0.08, 0.02, -0.5, 0.2, 'metal')                                                # spine between

def frigate_i(m):  # monitor: a low armoured hull, one huge twin turret and a citadel behind it
    m.block(-0.32, 0.32, -0.14, 0.04, -0.9, 0.55)
    m.block(-0.32, 0.32, -0.14, 0.04, 0.55, 0.95, 'hull', (0.45, 0.5), (0, -0.02))
    m.block(-0.33, 0.33, 0.02, 0.05, -0.7, 0.6, 'accent', (0.8, 1))
    m.turret(0, 0.04, 0.5, 0.16, 0.45)                                                                  # the big gun
    m.block(-0.18, 0.18, 0.04, 0.24, -0.55, 0.05, 'hull', (0.85, 1))                                     # citadel
    m.block(-0.12, 0.12, 0.24, 0.34, -0.45, -0.05, 'hull', (0.8, 1))
    m.block(-0.09, 0.09, 0.28, 0.33, -0.05, -0.02, 'glass')
    for sd in (-1, 1): m.turret(sd * 0.24, 0.04, -0.35, 0.06, 0.18)
    m.block(-0.3, 0.3, -0.16, 0.08, -1.05, -0.9, 'metal')
    for x in (-0.18, 0, 0.18): m.engine(x, -0.04, -1.05, 0.07, 0.07, 0.12)

def frigate_j(m):  # sail frigate: tall dorsal and ventral sails like a cathedral ship
    m.block(-0.2, 0.2, -0.1, 0.1, -0.9, 0.45)
    m.block(-0.2, 0.2, -0.1, 0.1, 0.45, 1.0, 'hull', (0.2, 0.4), (0, -0.02))
    m.fin(0, 0.1, 0.62, -0.6, 0.1, 0.025, 'hull', 0.35)                                                 # dorsal sail
    m.fin(0, 0.4, 0.6, -0.5, -0.25, 0.027, 'accent', 0.5)
    m.block(-0.02, 0.02, -0.5, -0.1, -0.55, 0.05, 'hull', (1, 0.4), (0, 0.12))                          # ventral sail
    m.block(-0.08, 0.08, 0.08, 0.16, 0.45, 0.7, 'glass', (0.6, 0.4))
    for sd in (-1, 1):
        m.plate(sd, 0.18, -0.85, -0.5, 0.42, -0.95, -0.8, 0.0, 0.02)
        m.turret(sd * 0.14, 0.1, 0.25, 0.06, 0.22)
        m.engine(sd * 0.1, 0, -0.9, 0.08, 0.08, 0.14)

def frigate_k(m):  # spear: a slim lance hull with turret outriggers on short wings
    m.block(-0.14, 0.14, -0.1, 0.08, -0.95, 0.6)
    m.block(-0.14, 0.14, -0.1, 0.08, 0.6, 1.2, 'hull', (0.1, 0.3), (0, -0.02))
    m.block(-0.08, 0.08, 0.08, 0.18, -0.4, 0.1, 'hull', (0.8, 1))
    m.block(-0.06, 0.06, 0.13, 0.17, 0.1, 0.13, 'glass')
    for sd in (-1, 1):
        x = sd * 0.46
        m.plate(sd, 0.13, -0.45, -0.05, 0.46, -0.35, -0.1, -0.01, 0.025)
        m.block(x - 0.07, x + 0.07, -0.06, 0.06, -0.5, 0.15, 'hull', (0.6, 0.7))                         # outriggers
        m.block(x - 0.072, x + 0.072, 0.03, 0.05, -0.4, 0.0, 'accent')
        m.turret(x, 0.06, -0.1, 0.06, 0.24)
        m.engine(x, 0, -0.5, 0.05, 0.05, 0.1)
    m.turret(0, 0.08, 0.4, 0.07, 0.24)
    m.engine(0, 0, -0.95, 0.09, 0.08, 0.14)

def gunboat_g(m):  # fortress: a square keep with four turrets on the corners and side cannons
    m.block(-0.38, 0.38, -0.15, 0.1, -0.6, 0.5)
    m.block(-0.38, 0.38, -0.15, 0.1, 0.5, 0.7, 'hull', (0.8, 0.6))
    m.block(-0.2, 0.2, 0.1, 0.3, -0.35, 0.15, 'hull', (0.85, 1))                                         # keep
    m.block(-0.14, 0.14, 0.24, 0.29, 0.15, 0.18, 'glass')
    m.block(-0.39, 0.39, 0.08, 0.11, -0.55, 0.45, 'accent', (1, 1))
    for sd in (-1, 1):
        for z in (-0.4, 0.3): m.turret(sd * 0.27, 0.1, z, 0.07, 0.22)
        m.gunpod(sd * 0.42, -0.04, -0.2, 0.3, 0.05, 0.25)
        m.engine(sd * 0.2, -0.03, -0.6, 0.09, 0.09, 0.12)

def gunboat_h(m):  # mortar boat: two great barrels angled up over a heavy base
    m.block(-0.34, 0.34, -0.16, 0.06, -0.65, 0.5)
    m.block(-0.34, 0.34, -0.16, 0.06, 0.5, 0.7, 'hull', (0.7, 0.6))
    m.block(-0.35, 0.35, 0.04, 0.08, -0.4, 0.3, 'accent', (0.9, 1))
    for sd in (-1, 1):
        x = sd * 0.15
        m.block(x - 0.1, x + 0.1, 0.06, 0.22, -0.25, 0.1, 'metal')                                       # mounts
        m.block(x - 0.05, x + 0.05, 0.12, 0.22, 0.0, 0.6, 'metal', (0.9, 0.9), (0, 0.3))                  # barrels, angled up
        m.block(x - 0.06, x + 0.06, 0.38, 0.5, 0.55, 0.62, 'metal')
        m.engine(x, -0.04, -0.65, 0.09, 0.08, 0.12)
    m.block(-0.1, 0.1, 0.06, 0.18, -0.6, -0.35, 'hull')
    m.block(-0.07, 0.07, 0.13, 0.17, -0.36, -0.34, 'glass')

def gunboat_i(m):  # flak hedgehog: a squat ball bristling with small guns
    m.egg(0.38, 0.28, -0.55, 0.55, 'hull', taper=0.55, mid=0.5)
    m.ring(0.0, 0.38, 0.035, 14, 'accent', 0.04)
    for k in range(10):
        a = 2 * math.pi * k / 10
        cx, cy = 0.3 * math.cos(a), 0.22 * math.sin(a)
        m.spike(cx, cy, 0.0, 0.025, 0.4, 'metal', cy * 0.4, cx * 0.6)                                    # flak guns
    m.turret(0, 0.27, 0.05, 0.08, 0.24)
    m.block(-0.1, 0.1, 0.05, 0.16, 0.42, 0.52, 'glass', (0.7, 0.6))
    for x in (-0.14, 0.14): m.engine(x, 0, -0.55, 0.08, 0.08, 0.12)

def gunboat_j(m):  # twin cannon: two giant parallel barrels on a squat hull
    m.block(-0.3, 0.3, -0.16, 0.06, -0.7, 0.25)
    m.block(-0.12, 0.12, 0.06, 0.2, -0.65, -0.35, 'hull', (0.85, 1))
    m.block(-0.09, 0.09, 0.15, 0.19, -0.35, -0.33, 'glass')
    for sd in (-1, 1):
        x = sd * 0.16
        m.block(x - 0.1, x + 0.1, -0.04, 0.14, -0.3, 0.3, 'metal')                                       # breech
        m.block(x - 0.06, x + 0.06, 0.0, 0.1, 0.3, 0.95, 'metal')                                         # barrel
        m.block(x - 0.075, x + 0.075, -0.015, 0.115, 0.85, 0.95, 'hull')                                  # muzzle
        m.block(x - 0.062, x + 0.062, 0.08, 0.102, 0.35, 0.8, 'accent')
        m.engine(x, -0.05, -0.7, 0.09, 0.08, 0.12)
        xb(m, sd * 0.3, sd * 0.36, -0.14, 0.04, -0.6, 0.15, 'hull')

def gunboat_k(m):  # crab: a wide shell with two claw arms that hold its guns
    m.egg(0.36, 0.14, -0.55, 0.4, 'hull', taper=0.6, mid=0.45)
    m.egg(0.24, 0.08, -0.4, 0.3, 'accent', y=0.1, taper=0.5)
    m.block(-0.1, 0.1, 0.05, 0.12, 0.3, 0.42, 'glass', (0.7, 0.5))
    for sd in (-1, 1):
        m.block(sd * 0.3 - 0.05, sd * 0.3 + 0.05, -0.05, 0.05, 0.0, 0.45, 'metal', (1, 1), (sd * 0.12, 0))  # arms
        m.spike(sd * 0.42, 0.03, 0.45, 0.05, 0.3, 'metal', 0, -sd * 0.08)                                 # claws
        m.spike(sd * 0.42, -0.06, 0.45, 0.04, 0.22, 'metal', -0.03, -sd * 0.02)
        m.gunpod(sd * 0.42, 0.0, 0.3, 0.45, 0.035, 0.3)
        for z in (-0.4, -0.2): m.spike(sd * 0.3, -0.08, z, 0.03, 0.25, 'accent', -0.06, sd * 0.25)      # legs
        m.engine(sd * 0.14, 0, -0.55, 0.08, 0.07, 0.12)

# Large
def destroyer_g(m):  # sword: a long blade, a crossguard of wings and a pommel engine
    m.block(-0.2, 0.2, -0.06, 0.06, -0.6, 1.0)
    m.block(-0.2, 0.2, -0.06, 0.06, 1.0, 1.5, 'hull', (0.05, 0.3))                                        # blade tip
    m.block(-0.01, 0.01, 0.06, 0.09, -0.5, 1.35, 'accent', (1, 1))                                       # fuller
    m.block(-0.55, 0.55, -0.1, 0.1, -0.85, -0.6, 'hull', (0.8, 1))                                       # crossguard
    for sd in (-1, 1):
        m.spike(sd * 0.55, 0, -0.75, 0.06, 0.25, 'metal', 0, sd * 0.05)
        m.turret(sd * 0.4, 0.1, -0.72, 0.07, 0.22)
    m.block(-0.12, 0.12, -0.12, 0.12, -1.3, -0.85, 'metal')                                              # grip
    m.ring(-1.05, 0.13, 0.03, 10, 'accent', 0.04)
    m.egg(0.2, 0.2, -1.6, -1.25, 'hull', taper=0.5)                                                      # pommel
    m.block(-0.08, 0.08, 0.1, 0.18, -0.8, -0.65, 'glass', (0.8, 0.6))
    m.turret(0, 0.06, 0.2, 0.08, 0.3)
    m.turret(0, 0.06, 0.65, 0.07, 0.26)
    m.engine(0, 0, -1.6, 0.11, 0.11, 0.12)

def destroyer_h(m):  # torpedo lancer: a long spine lined with racks of torpedoes
    m.block(-0.12, 0.12, -0.1, 0.1, -1.4, 1.1, 'metal')
    m.block(-0.22, 0.22, -0.14, 0.12, 0.8, 1.45, 'hull', (0.3, 0.5), (0, -0.02))                         # prow
    m.block(-0.12, 0.12, 0.1, 0.24, 0.85, 1.15, 'hull', (0.8, 0.8))
    m.block(-0.08, 0.08, 0.17, 0.22, 1.15, 1.18, 'glass')
    for z in (-0.9, -0.35, 0.2):
        for sd in (-1, 1):
            m.block(sd * 0.12 if sd > 0 else -0.42, 0.42 if sd > 0 else -0.12, -0.08, 0.08, z - 0.2, z + 0.2, 'hull', (1, 0.8))  # racks
            for k in range(3):
                x = sd * (0.18 + k * 0.09)
                m.block(x - 0.03, x + 0.03, 0.08, 0.12, z - 0.18, z + 0.24, 'metal', (0.4, 0.4))          # torpedoes
            xb(m, sd * 0.4, sd * 0.43, -0.06, 0.06, z - 0.2, z + 0.2, 'accent')
    m.block(-0.3, 0.3, -0.18, 0.16, -1.65, -1.4, 'metal')
    for x in (-0.15, 0.15): m.engine(x, 0, -1.65, 0.1, 0.1, 0.12)

def destroyer_i(m):  # stealth wedge: a flat faceted arrowhead with glowing slits
    m.block(-0.6, 0.6, -0.08, 0.04, -1.2, -0.1, 'metal', (0.4, 0.8))
    m.block(-0.24, 0.24, -0.08, 0.04, -0.1, 1.35, 'metal', (0.05, 0.6))
    m.block(-0.3, 0.3, 0.04, 0.16, -1.0, 0.3, 'metal', (0.2, 0.6), (0, -0.04))                           # raised spine
    m.block(-0.1, 0.1, 0.1, 0.17, -0.2, 0.15, 'glass', (0.5, 0.5))
    for sd in (-1, 1):
        for k in range(3): xb(m, sd * (0.15 + k * 0.12), sd * (0.2 + k * 0.12), 0.03, 0.05, -0.9 + k * 0.08, -0.55 + k * 0.08, 'glow')  # slits
        m.fin(sd * 0.5, 0.0, 0.2, -1.2, -0.9, 0.018, 'metal', 0.3)
        xb(m, sd * 0.55, sd * 0.6, -0.08, 0.04, -1.2, -0.95, 'accent')
    for x in (-0.3, -0.1, 0.1, 0.3): m.engine(x, -0.02, -1.2, 0.07, 0.04, 0.08)

def destroyer_j(m):  # twin spine: two long hulls, braced with cross beams and a gun deck between
    for sd in (-1, 1):
        x = sd * 0.3
        m.block(x - 0.1, x + 0.1, -0.1, 0.08, -1.3, 0.8)
        m.block(x - 0.1, x + 0.1, -0.1, 0.08, 0.8, 1.35, 'hull', (0.2, 0.5), (0, -0.02))
        m.block(x - 0.102, x + 0.102, 0.06, 0.09, -1.0, 0.7, 'accent', (1, 1))
        m.engine(x, -0.01, -1.3, 0.08, 0.08, 0.14)
    for z in (-0.9, -0.4, 0.1, 0.6): m.block(-0.2, 0.2, -0.04, 0.02, z - 0.05, z + 0.05, 'metal')        # braces
    m.block(-0.2, 0.2, -0.02, 0.06, -0.3, 0.3, 'hull')                                                     # gun deck
    m.turret(0, 0.06, 0.0, 0.1, 0.36)
    m.block(-0.12, 0.12, 0.06, 0.24, -0.75, -0.4, 'hull', (0.8, 1))
    m.block(-0.09, 0.09, 0.18, 0.23, -0.4, -0.37, 'glass')
    m.block(-0.012, 0.012, 0.24, 0.44, -0.65, -0.61, 'metal')

def destroyer_k(m):  # ram: a massive armoured beak with spikes, built to break hulls
    m.block(-0.26, 0.26, -0.14, 0.1, -1.3, 0.3)
    m.block(-0.36, 0.36, -0.2, 0.16, 0.3, 0.9, 'metal', (0.9, 0.8))                                        # ram housing
    m.block(-0.36, 0.36, -0.2, 0.16, 0.9, 1.45, 'metal', (0.05, 0.1), (0, -0.02))                          # the beak
    for sd in (-1, 1): xb(m, sd * 0.3, sd * 0.36, 0.16, 0.18, 0.35, 0.85, 'accent')                       # warning stripes
    for sd in (-1, 1):
        for z in (0.5, 0.75): m.spike(sd * 0.32, 0.0, z, 0.04, 0.3, 'metal', 0.0, sd * 0.12)
        m.turret(sd * 0.18, 0.1, -0.35, 0.07, 0.22)
        m.plate(sd, 0.25, -1.25, -0.8, 0.5, -1.35, -1.15, -0.02, 0.022)
    m.block(-0.14, 0.14, 0.1, 0.26, -0.9, -0.5, 'hull', (0.8, 1))
    m.block(-0.1, 0.1, 0.2, 0.25, -0.5, -0.47, 'glass')
    m.block(-0.3, 0.3, -0.16, 0.12, -1.5, -1.3, 'metal')
    for x in (-0.18, 0, 0.18): m.engine(x, -0.02, -1.5, 0.08, 0.08, 0.12)

def battleship_g(m):  # citadel: a stepped ziggurat of armour crowned with turrets
    m.block(-0.55, 0.55, -0.2, 0.06, -1.35, 0.9)
    m.block(-0.55, 0.55, -0.2, 0.06, 0.9, 1.4, 'hull', (0.5, 0.6), (0, -0.03))
    m.block(-0.42, 0.42, 0.06, 0.18, -1.15, 0.75, 'hull', (0.9, 1))                                       # step 1
    m.block(-0.3, 0.3, 0.18, 0.3, -0.95, 0.45, 'hull', (0.9, 1))                                          # step 2
    m.block(-0.18, 0.18, 0.3, 0.44, -0.75, 0.1, 'hull', (0.85, 1))                                         # step 3
    m.block(-0.14, 0.14, 0.38, 0.43, 0.1, 0.13, 'glass')
    for y, w, z0, z1 in ((0.16, 0.43, -1.1, 0.7), (0.28, 0.31, -0.9, 0.4)): m.block(-w, w, y, y + 0.025, z0, z1, 'accent', (1, 1))
    m.turret(0, 0.06, 1.05, 0.12, 0.4)
    m.turret(0, 0.18, 0.62, 0.11, 0.36)
    m.turret(0, 0.3, 0.3, 0.1, 0.32)
    for sd in (-1, 1):
        for z in (-0.9, -0.3, 0.3): m.turret(sd * 0.48, 0.06, z, 0.07, 0.22)
        m.block(sd * 0.1 - 0.03, sd * 0.1 + 0.03, 0.44, 0.75, -0.6, -0.5, 'metal', (0.4, 1))
    m.block(-0.5, 0.5, -0.24, 0.14, -1.6, -1.35, 'metal')
    for x in (-0.36, -0.12, 0.12, 0.36): m.engine(x, -0.05, -1.6, 0.09, 0.1, 0.12)

def battleship_h(m):  # spinal lance: the whole ship is built around one enormous gun
    m.block(-0.38, 0.38, -0.2, 0.12, -1.4, 0.3)
    m.block(-0.38, 0.38, -0.2, 0.12, 0.3, 0.75, 'hull', (0.6, 0.7))
    m.block(-0.12, 0.12, -0.1, 0.1, 0.3, 1.75, 'metal')                                                   # the lance
    for z in (0.75, 1.0, 1.25, 1.5): m.ring(z, 0.16, 0.04, 10, 'accent', 0.05)                            # focusing rings
    m.block(-0.06, 0.06, -0.06, 0.06, 1.74, 1.78, 'glow')
    m.block(-0.24, 0.24, 0.12, 0.3, -1.1, -0.2, 'hull', (0.85, 1))
    m.block(-0.14, 0.14, 0.3, 0.44, -0.95, -0.4, 'hull', (0.8, 1))
    m.block(-0.1, 0.1, 0.38, 0.43, -0.4, -0.37, 'glass')
    m.block(-0.02, 0.02, 0.44, 0.75, -0.8, -0.74, 'metal')
    for sd in (-1, 1):
        x = sd * 0.48
        m.block(x - 0.1, x + 0.1, -0.16, 0.06, -1.3, 0.2, 'hull', (0.6, 0.8))                              # side hulls
        m.block(x - 0.102, x + 0.102, 0.04, 0.07, -1.1, 0.0, 'accent')
        for z in (-0.8, -0.2): m.turret(x, 0.06, z, 0.07, 0.22)
    m.block(-0.44, 0.44, -0.24, 0.16, -1.65, -1.4, 'metal')
    for x in (-0.3, -0.1, 0.1, 0.3): m.engine(x, -0.04, -1.65, 0.08, 0.1, 0.12)

def battleship_i(m):  # monolith: a vast black slab split by glowing seams
    m.block(-0.45, 0.45, -0.25, 0.25, -1.4, 1.1, 'metal')
    m.block(-0.45, 0.45, -0.25, 0.25, 1.1, 1.45, 'metal', (0.6, 0.6))
    for z in (-1.0, -0.5, 0.0, 0.5, 1.0): m.block(-0.46, 0.46, -0.26, 0.26, z - 0.015, z + 0.015, 'glow')     # seams
    m.block(-0.005, 0.005, 0.25, 0.27, -1.35, 1.05, 'accent')
    m.block(-0.2, 0.2, 0.25, 0.38, -0.9, -0.3, 'hull', (0.8, 1))
    m.block(-0.14, 0.14, 0.32, 0.37, -0.3, -0.27, 'glass')
    for sd in (-1, 1):
        m.turret(sd * 0.25, 0.25, 0.3, 0.09, 0.3)
        m.turret(sd * 0.25, 0.25, 0.8, 0.08, 0.26)
        for y in (-0.15, 0.15): m.block(sd * 0.45 if sd > 0 else -0.55, 0.55 if sd > 0 else -0.45, y - 0.04, y + 0.04, -1.2, -0.6, 'hull')
    for x in (-0.25, 0.0, 0.25):
        for y in (-0.12, 0.12): m.engine(x, y, -1.4, 0.08, 0.08, 0.1)

def battleship_j(m):  # trident dreadnought: a long central hull flanked by two shorter ones
    m.block(-0.24, 0.24, -0.16, 0.12, -1.45, 0.9)
    m.block(-0.24, 0.24, -0.16, 0.12, 0.9, 1.55, 'hull', (0.2, 0.5), (0, -0.03))
    m.block(-0.15, 0.15, 0.12, 0.28, -0.9, 0.0, 'hull', (0.85, 1))
    m.block(-0.1, 0.1, 0.28, 0.42, -0.75, -0.2, 'hull', (0.8, 1))
    m.block(-0.08, 0.08, 0.36, 0.41, -0.2, -0.17, 'glass')
    m.turret(0, 0.12, 0.45, 0.11, 0.38)
    m.turret(0, 0.12, 0.95, 0.09, 0.3)
    for sd in (-1, 1):
        x = sd * 0.58
        m.block(x - 0.16, x + 0.16, -0.14, 0.08, -1.2, 0.45)
        m.block(x - 0.16, x + 0.16, -0.14, 0.08, 0.45, 0.95, 'hull', (0.25, 0.5), (0, -0.02))
        m.block(x - 0.162, x + 0.162, 0.06, 0.09, -0.9, 0.3, 'accent')
        m.turret(x, 0.08, 0.1, 0.08, 0.26)
        m.turret(x, 0.08, -0.5, 0.07, 0.22)
        m.engine(x, -0.03, -1.2, 0.09, 0.08, 0.12)
        for z in (-0.6, 0.2): m.block(min(sd * 0.24, sd * 0.42), max(sd * 0.24, sd * 0.42), -0.06, 0.02, z - 0.08, z + 0.08, 'metal')
    m.block(-0.28, 0.28, -0.2, 0.16, -1.7, -1.45, 'metal')
    for x in (-0.12, 0.12): m.engine(x, -0.02, -1.7, 0.1, 0.1, 0.12)

def battleship_k(m):  # ark: a rounded hull with a great habitat ring and twin spires
    m.egg(0.45, 0.25, -1.45, 1.4, 'hull', taper=0.35, mid=0.45)
    m.egg(0.3, 0.12, -1.2, 1.0, 'accent', y=0.2, taper=0.4)
    m.ring(-0.45, 0.62, 0.08, 22, 'hull', 0.12)                                                            # habitat ring
    m.ring(-0.45, 0.625, 0.082, 22, 'glass', 0.025)
    for a in (math.pi / 4, 3 * math.pi / 4, 5 * math.pi / 4, 7 * math.pi / 4):
        cx, cy = 0.5 * math.cos(a), 0.5 * math.sin(a)
        m.block(cx - 0.03, cx + 0.03, cy - 0.03, cy + 0.03, -0.5, -0.4, 'metal')
    for sd in (-1, 1): m.block(sd * 0.12 - 0.04, sd * 0.12 + 0.04, 0.25, 0.75, 0.0, 0.12, 'metal', (0.3, 1))  # spires
    m.block(-0.12, 0.12, 0.25, 0.36, 0.3, 0.6, 'glass', (0.6, 0.6))
    m.turret(0, 0.25, 0.85, 0.1, 0.34)
    for sd in (-1, 1): m.turret(sd * 0.3, 0.15, 0.4, 0.07, 0.24)
    for x in (-0.22, 0, 0.22): m.engine(x, 0, -1.45, 0.09, 0.09, 0.12)

def carrier_g(m):  # angled deck: a slab with a second deck angled off to the side and two islands
    m.block(-0.45, 0.45, -0.16, 0.06, -1.3, 1.1)
    m.block(-0.45, 0.45, -0.16, 0.06, 1.1, 1.3, 'hull', (0.8, 0.6))
    m.block(-0.38, 0.38, -0.28, -0.16, -1.2, 1.1, 'metal', (0.8, 1))
    m.block(-0.36, 0.36, -0.12, 0.02, 1.15, 1.29, 'void')
    m.block(-0.15, 0.25, -0.02, 0.07, -0.2, 0.9, 'hull', (1, 1), (-0.45, 0))                               # angled deck
    for z in (-1.0, -0.5, 0.0, 0.5): m.block(-0.03, 0.03, 0.06, 0.075, z, z + 0.25, 'accent')
    for x, z in ((0.33, -0.6), (0.33, 0.35)):
        m.block(x - 0.09, x + 0.09, 0.06, 0.32, z - 0.2, z + 0.2, 'hull', (0.85, 1))                         # islands
        m.block(x - 0.07, x + 0.07, 0.24, 0.3, z + 0.2, z + 0.22, 'glass')
        m.block(x - 0.012, x + 0.012, 0.32, 0.5, z - 0.05, z, 'metal')
    m.turret(-0.32, 0.06, -0.9, 0.07, 0.2)
    m.block(-0.44, 0.44, -0.2, 0.1, -1.5, -1.3, 'metal')
    for x in (-0.3, -0.1, 0.1, 0.3): m.engine(x, -0.05, -1.5, 0.08, 0.08, 0.1)

def carrier_h(m):  # hangar wheel: a spine through a closed wheel of hangar modules, four spokes
    m.block(-0.14, 0.14, -0.14, 0.14, -1.4, 1.1, 'metal')
    m.block(-0.26, 0.26, -0.18, 0.18, 0.9, 1.4, 'hull', (0.4, 0.5))
    m.block(-0.14, 0.14, 0.13, 0.2, 1.05, 1.3, 'glass', (0.7, 0.5))
    n = 12
    for k in range(n):                                                                                      # the wheel
        a0, a1 = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n
        x0, y0, x1, y1 = 0.72 * math.cos(a0), 0.55 * math.sin(a0), 0.72 * math.cos(a1), 0.55 * math.sin(a1)
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        hw, hh = abs(x1 - x0) / 2 + 0.08, abs(y1 - y0) / 2 + 0.08
        m.block(cx - hw, cx + hw, cy - hh, cy + hh, -0.5, 0.05, 'hull', over={1: 'void'} if k % 3 == 0 else None)
        if k % 3 == 1: m.block(cx - hw - 0.005, cx + hw + 0.005, cy - 0.025, cy + 0.025, -0.45, 0.0, 'accent')
    for a in (0, math.pi / 2, math.pi, 3 * math.pi / 2):                                                    # spokes
        cx, cy = 0.42 * math.cos(a), 0.32 * math.sin(a)
        hw, hh = (0.28, 0.035) if abs(math.cos(a)) > 0.5 else (0.035, 0.2)
        m.block(cx - hw, cx + hw, cy - hh, cy + hh, -0.3, -0.15, 'metal')
    m.turret(0, 0.14, 0.6, 0.07, 0.22)
    m.block(-0.3, 0.3, -0.22, 0.22, -1.6, -1.4, 'metal')
    for x, y in ((-0.14, -0.1), (0.14, -0.1), (-0.14, 0.1), (0.14, 0.1)): m.engine(x, y, -1.6, 0.08, 0.08, 0.1)

def carrier_i(m):  # manta carrier: a vast wing with launch bays along its trailing edge
    m.block(-0.2, 0.2, -0.14, 0.14, -1.0, 1.0, 'hull', (0.4, 0.6))
    m.block(-0.12, 0.12, 0.1, 0.22, 0.4, 0.85, 'hull', (0.6, 0.6))
    m.block(-0.09, 0.09, 0.16, 0.22, 0.85, 0.9, 'glass')
    for sd in (-1, 1):
        m.plate(sd, 0.18, -0.95, 0.7, 1.1, -0.7, -0.25, 0.0, 0.07)                                          # the wing
        m.plate(sd, 0.5, -0.8, -0.3, 1.1, -0.72, -0.58, 0.071, 0.012, 'accent')
        for k in range(4):
            x = sd * (0.35 + k * 0.18)
            m.block(x - 0.06, x + 0.06, -0.06, 0.04, -0.98 + k * 0.08, -0.88 + k * 0.08, 'metal', over={0: 'void'})  # launch bays
        m.turret(sd * 0.45, 0.07, -0.3, 0.06, 0.2)
    for x in (-0.12, 0.12): m.engine(x, 0, -1.0, 0.09, 0.09, 0.12)

def carrier_j(m):  # tiered decks: three flight decks stacked like a ziggurat, the hangars open at the bow
    for k, (w, y0, z0, z1) in enumerate(((0.5, -0.2, -1.3, 1.1), (0.38, -0.04, -1.1, 0.9), (0.26, 0.12, -0.9, 0.7))):
        m.block(-w, w, y0, y0 + 0.16, z0, z1, 'hull')
        m.block(-w + 0.06, w - 0.06, y0 + 0.02, y0 + 0.12, z1 - 0.01, z1 + 0.012, 'void')                    # hangar mouths
        for sd in (-1, 1): xb(m, sd * (w - 0.05), sd * (w - 0.02), y0 + 0.16, y0 + 0.175, z0 + 0.15, z1 - 0.15, 'accent')  # deck edge lights
    m.block(-0.12, 0.12, 0.28, 0.46, -0.6, -0.2, 'hull', (0.8, 1))
    m.block(-0.09, 0.09, 0.38, 0.45, -0.2, -0.17, 'glass')
    m.block(-0.012, 0.012, 0.46, 0.7, -0.5, -0.46, 'metal')
    for sd in (-1, 1): m.turret(sd * 0.44, -0.04, -0.6, 0.06, 0.2)
    m.block(-0.48, 0.48, -0.22, 0.12, -1.5, -1.3, 'metal')
    for x in (-0.32, -0.11, 0.11, 0.32): m.engine(x, -0.05, -1.5, 0.08, 0.08, 0.1)

def carrier_k(m):  # hive: a swollen segmented body, its back studded with launch pits, a crown of spikes
    for z0, z1, rx, ry in ((-1.25, -0.45, 0.48, 0.3), (-0.55, 0.35, 0.62, 0.38), (0.25, 1.05, 0.5, 0.3)):  # segments
        m.egg(rx, ry, z0, z1, 'hull', taper=0.65, mid=0.5)
        m.egg(rx * 0.55, ry * 0.3, z0 + 0.1, z1 - 0.1, 'accent', y=ry * 0.72, taper=0.6)
    for x, z in ((-0.25, -0.35), (0.25, -0.35), (0.0, -0.05), (-0.25, 0.2), (0.25, 0.2), (0.0, 0.6), (-0.2, -0.9), (0.2, -0.9)):
        m.block(x - 0.07, x + 0.07, 0.3, 0.4, z - 0.07, z + 0.07, 'metal', over={3: 'void'})                 # launch pits
    for k in range(5):                                                                                      # crown of spikes
        a = math.pi * (0.15 + 0.7 * k / 4)
        m.spike(0.35 * math.cos(a), 0.2 * math.sin(a), 0.85, 0.04, 0.45, 'metal', 0.2 * math.sin(a), 0.3 * math.cos(a))
    m.block(-0.1, 0.1, 0.05, 0.14, 0.95, 1.08, 'glass', (0.7, 0.6))
    for sd in (-1, 1): m.turret(sd * 0.48, 0.1, -0.1, 0.06, 0.2)
    for x in (-0.2, 0.0, 0.2): m.engine(x, -0.05, -1.25, 0.09, 0.09, 0.12)

# ---------------------------------------------------------------- variants 12-16: five more designs per ship type (v0.83)
# Small
def scout_l(m):    # halo probe: a round core inside a vertical sensor halo, a glowing eye at the front
    m.egg(0.13, 0.13, -0.4, 0.35, 'hull', taper=0.35, mid=0.5)
    m.ring(0.0, 0.26, 0.03, 16, 'metal', 0.03)                                                   # the halo
    m.ring(0.0, 0.262, 0.031, 16, 'accent', 0.008)
    for a in (math.pi / 4, 3 * math.pi / 4, 5 * math.pi / 4, 7 * math.pi / 4):
        cx, cy = 0.17 * math.cos(a), 0.17 * math.sin(a)
        m.block(cx - 0.012, cx + 0.012, cy - 0.012, cy + 0.012, -0.03, 0.03, 'metal')
    m.block(-0.05, 0.05, -0.05, 0.05, 0.33, 0.42, 'glow', (0.5, 0.5))                            # the eye
    m.spike(0, 0.12, 0.05, 0.012, 0.3, 'metal', 0.06)
    m.engine(0, 0, -0.4, 0.06, 0.06, 0.1)

def scout_m(m):    # dragonfly: a long segmented tail, a bulb head and two pairs of glass wings
    m.egg(0.08, 0.07, 0.1, 0.6, 'hull', taper=0.4, mid=0.45)
    m.block(-0.05, 0.05, 0.05, 0.1, 0.35, 0.55, 'glass', (0.6, 0.4))
    for k in range(5): m.block(-0.035, 0.035, -0.035, 0.035, -0.6 + k * 0.14, -0.48 + k * 0.14, 'metal' if k % 2 else 'hull')
    for sd in (-1, 1):
        m.plate(sd, 0.06, 0.2, 0.35, 0.5, 0.15, 0.25, 0.03, 0.008, 'glass', 0.06)               # front wings
        m.plate(sd, 0.06, 0.0, 0.14, 0.44, -0.1, -0.02, 0.03, 0.008, 'glass', 0.05)             # rear wings
        xb(m, sd * 0.48, sd * 0.52, 0.04, 0.08, 0.12, 0.24, 'accent')
    m.engine(0, 0, -0.6, 0.04, 0.04, 0.08)

def scout_n(m):    # pathfinder: a chunky sensor pod with a big forward lens and side thrusters on pylons
    m.block(-0.12, 0.12, -0.1, 0.1, -0.35, 0.25, 'hull', (0.85, 0.85))
    m.block(-0.12, 0.12, -0.1, 0.1, 0.25, 0.35, 'glass', (0.7, 0.7))                              # the lens
    m.block(-0.06, 0.06, 0.1, 0.15, -0.25, 0.1, 'accent', (0.8, 1))
    m.block(-0.012, 0.012, 0.15, 0.32, -0.2, -0.16, 'metal')
    for sd in (-1, 1):
        xb(m, sd * 0.12, sd * 0.28, -0.02, 0.02, -0.2, -0.1, 'metal')
        m.block(sd * 0.3 - 0.045, sd * 0.3 + 0.045, -0.045, 0.045, -0.3, 0.05, 'hull', (0.6, 0.6))
        m.engine(sd * 0.3, 0, -0.3, 0.035, 0.035, 0.08)
    m.engine(0, 0, -0.35, 0.07, 0.06, 0.1)

def scout_o(m):    # arrow: an arrowhead nose on a long boom, fletching fins at the tail
    m.block(-0.18, 0.18, -0.03, 0.03, 0.15, 0.62, 'hull', (0.05, 0.4))                             # arrowhead
    m.block(-0.06, 0.06, 0.03, 0.09, 0.15, 0.4, 'glass', (0.3, 0.4))
    m.block(-0.03, 0.03, -0.03, 0.03, -0.5, 0.15, 'metal')                                         # the shaft
    for sd in (-1, 1):
        m.plate(sd, 0.03, -0.5, -0.25, 0.2, -0.56, -0.44, 0.0, 0.01, 'accent')
        xb(m, sd * 0.16, sd * 0.19, -0.03, 0.03, 0.12, 0.2, 'accent')
    m.fin(0, 0.03, 0.2, -0.5, -0.25, 0.01, 'accent', 0.4)
    m.engine(0, 0, -0.5, 0.045, 0.045, 0.08)

def scout_p(m):    # seed pod: a smooth pod with four tail vanes and a ring of sensor spines at the nose
    m.egg(0.1, 0.1, -0.4, 0.5, 'hull', taper=0.3, mid=0.4)
    m.egg(0.06, 0.04, -0.2, 0.3, 'accent', y=0.08, taper=0.5)
    for a in (0, math.pi / 2, math.pi, 3 * math.pi / 2):
        cx, cy = math.cos(a), math.sin(a)
        hw, hh = (0.14, 0.012) if abs(cx) > 0.5 else (0.012, 0.14)
        m.block(cx * 0.14 - hw, cx * 0.14 + hw, cy * 0.14 - hh, cy * 0.14 + hh, -0.5, -0.25, 'metal', (1, 1) if abs(cx) > 0.5 else (1, 1))
    for k in range(6):
        a = 2 * math.pi * k / 6
        m.spike(0.06 * math.cos(a), 0.06 * math.sin(a), 0.35, 0.01, 0.22, 'metal', 0.08 * math.sin(a), 0.08 * math.cos(a))
    m.engine(0, 0, -0.42, 0.05, 0.05, 0.08)

def fighter_l(m):  # warbird delta: a big delta wing, wingtip fins and a long nose
    m.block(-0.1, 0.1, -0.06, 0.06, -0.55, 0.35)
    m.block(-0.1, 0.1, -0.06, 0.06, 0.35, 0.75, 'hull', (0.2, 0.3), (0, -0.02))
    m.block(-0.07, 0.07, 0.06, 0.14, 0.05, 0.4, 'glass', (0.6, 0.4), (0, -0.03))
    for sd in (-1, 1):
        m.plate(sd, 0.08, -0.55, 0.3, 0.55, -0.6, -0.45, -0.01, 0.018)                              # the delta
        m.fin(sd * 0.55, -0.01, 0.18, -0.62, -0.42, 0.014, 'accent', 0.4)
        xb(m, sd * 0.12, sd * 0.4, -0.012, 0.0, -0.45, -0.2, 'accent', (1, 1))
        m.gunpod(sd * 0.32, -0.05, -0.3, 0.0, 0.035, 0.25, twin=False)
        m.engine(sd * 0.07, 0, -0.55, 0.06, 0.06, 0.1)

def fighter_m(m):  # ring-wing: a cockpit pod inside a ring wing with guns at four points
    m.egg(0.1, 0.1, -0.45, 0.65, 'hull', taper=0.3, mid=0.5)
    m.block(-0.06, 0.06, 0.07, 0.14, 0.05, 0.35, 'glass', (0.6, 0.4))
    m.ring(-0.2, 0.33, 0.04, 16, 'hull', 0.13)
    m.ring(-0.2, 0.333, 0.042, 16, 'accent', 0.025)
    for a in (math.pi / 4, 3 * math.pi / 4, 5 * math.pi / 4, 7 * math.pi / 4):
        cx, cy = 0.33 * math.cos(a), 0.33 * math.sin(a)
        m.block(cx - 0.02, cx + 0.02, cy - 0.02, cy + 0.02, -0.15, 0.2, 'metal')                     # gun barrels
        rx, ry = 0.2 * math.cos(a), 0.2 * math.sin(a)
        m.block(rx - 0.015, rx + 0.015, ry - 0.015, ry + 0.015, -0.3, -0.1, 'metal')
    m.engine(0, 0, -0.45, 0.08, 0.08, 0.1)

def fighter_n(m):  # gull-wing: wings that climb from the body then drop to gun-tipped ends
    m.block(-0.12, 0.12, -0.07, 0.07, -0.5, 0.25)
    m.block(-0.12, 0.12, -0.07, 0.07, 0.25, 0.6, 'hull', (0.4, 0.4), (0, -0.02))
    m.block(-0.08, 0.08, 0.07, 0.15, -0.05, 0.3, 'glass', (0.65, 0.4), (0, -0.03))
    for sd in (-1, 1):
        m.plate(sd, 0.1, -0.35, 0.05, 0.32, -0.3, -0.05, 0.0, 0.018, 'hull', 0.14)                  # inner wing climbs
        m.plate(sd, 0.32, -0.3, -0.05, 0.56, -0.38, -0.2, 0.14, 0.016, 'hull', -0.06)               # outer wing drops
        m.gunpod(sd * 0.56, -0.07, -0.42, -0.15, 0.035, 0.3, twin=False)
        xb(m, sd * 0.3, sd * 0.34, 0.15, 0.17, -0.3, -0.05, 'accent')
        m.engine(sd * 0.08, 0, -0.5, 0.06, 0.06, 0.1)

def fighter_o(m):  # hornet: a fat abdomen with a stinger, a narrow waist and four X wings
    m.egg(0.14, 0.12, -0.7, -0.1, 'hull', taper=0.35, mid=0.5)                                    # abdomen
    for z in (-0.55, -0.4, -0.25): m.block(-0.145, 0.145, 0.0, 0.122, z - 0.02, z + 0.02, 'accent')
    m.spike(0, 0, -0.7, 0.03, -0.22, 'metal')
    m.block(-0.05, 0.05, -0.05, 0.05, -0.12, 0.05, 'metal')                                        # waist
    m.egg(0.1, 0.09, 0.0, 0.5, 'hull', taper=0.4, mid=0.4)
    m.block(-0.07, 0.07, 0.04, 0.11, 0.2, 0.45, 'glass', (0.6, 0.4))
    for sx in (-1, 1):
        for sy in (-1, 1):
            m.plate(sx, 0.06, 0.0, 0.2, 0.38, -0.12, -0.02, 0.0, 0.01, 'glass', sy * 0.18)
    for sd in (-1, 1): m.gunpod(sd * 0.09, -0.07, 0.25, 0.45, 0.025, 0.2, twin=False)

def fighter_p(m):  # spearhead: a long nose cannon, stub wings with pods and two canted tails
    m.block(-0.14, 0.14, -0.07, 0.07, -0.55, 0.2)
    m.block(-0.14, 0.14, -0.07, 0.07, 0.2, 0.45, 'hull', (0.5, 0.5), (0, -0.02))
    m.block(-0.025, 0.025, -0.04, 0.01, 0.4, 0.85, 'metal')                                        # nose cannon
    m.block(-0.035, 0.035, -0.05, 0.02, 0.8, 0.86, 'accent')
    m.block(-0.09, 0.09, 0.07, 0.16, -0.15, 0.25, 'glass', (0.7, 0.4), (0, -0.03))
    for sd in (-1, 1):
        m.plate(sd, 0.13, -0.3, 0.0, 0.34, -0.25, -0.1, -0.02, 0.018)
        m.egg(0.045, 0.045, -0.35, 0.05, 'metal', x=sd * 0.36, y=-0.03, taper=0.5)
        m.plate(sd, 0.08, -0.55, -0.3, 0.2, -0.6, -0.48, 0.06, 0.012, 'accent', 0.26)            # canted tails
        m.engine(sd * 0.08, 0, -0.55, 0.06, 0.06, 0.1)

def heavy_l(m):    # flying wing: a broad bomber wing, four buried engines and a bomb bay
    m.block(-0.18, 0.18, -0.08, 0.08, -0.5, 0.5, 'hull', (0.3, 0.5))
    m.block(-0.1, 0.1, 0.06, 0.13, 0.05, 0.4, 'glass', (0.5, 0.4))
    m.block(-0.1, 0.1, -0.1, -0.08, -0.3, 0.1, 'void')                                             # bomb bay
    for sd in (-1, 1):
        m.plate(sd, 0.17, -0.5, 0.35, 0.72, -0.55, -0.35, 0.0, 0.045)
        m.plate(sd, 0.5, -0.5, -0.38, 0.72, -0.56, -0.48, 0.046, 0.008, 'accent')
        for x in (0.24, 0.38): m.engine(sd * x, 0.0, -0.44, 0.05, 0.035, 0.08)
        m.gunpod(sd * 0.22, -0.06, -0.05, 0.2, 0.04, 0.2)

def heavy_m(m):    # pod gunship: a fat egg body carrying four gun pods on short pylons
    m.egg(0.2, 0.17, -0.6, 0.6, 'hull', taper=0.4, mid=0.5)
    m.block(-0.1, 0.1, 0.1, 0.18, 0.15, 0.45, 'glass', (0.6, 0.4))
    m.block(-0.205, 0.205, -0.02, 0.02, -0.5, 0.4, 'accent', (0.6, 1))
    for sx in (-1, 1):
        for y in (-0.08, 0.1):
            xb(m, sx * 0.18, sx * 0.34, y - 0.015, y + 0.015, -0.15, 0.0, 'metal')
            m.gunpod(sx * 0.38, y, -0.25, 0.15, 0.05, 0.25)
    m.engine(0, 0, -0.6, 0.1, 0.09, 0.12)

def heavy_n(m):    # hammerhead bomber: a wide gun-laden head on a narrow body
    m.block(-0.1, 0.1, -0.08, 0.08, -0.6, 0.3)
    m.block(-0.45, 0.45, -0.07, 0.07, 0.25, 0.45, 'hull', (0.9, 0.7))                              # the hammer
    m.block(-0.08, 0.08, 0.07, 0.14, 0.25, 0.42, 'glass', (0.7, 0.5))
    for sd in (-1, 1):
        m.gunpod(sd * 0.38, 0.0, 0.3, 0.45, 0.05, 0.22)
        xb(m, sd * 0.2, sd * 0.3, 0.07, 0.09, 0.27, 0.43, 'accent')
        m.plate(sd, 0.1, -0.6, -0.3, 0.32, -0.65, -0.5, 0.0, 0.02)
        m.engine(sd * 0.06, 0, -0.6, 0.05, 0.06, 0.1)

def heavy_o(m):    # dropship: a stepped armoured box on landing legs, twin chin cannons
    m.block(-0.22, 0.22, -0.1, 0.12, -0.55, 0.3)
    m.block(-0.22, 0.22, -0.1, 0.12, 0.3, 0.5, 'hull', (0.7, 0.5), (0, -0.03))
    m.block(-0.15, 0.15, 0.12, 0.22, -0.4, 0.1, 'hull', (0.85, 0.8))
    m.block(-0.12, 0.12, 0.13, 0.2, 0.1, 0.16, 'glass')
    m.block(-0.225, 0.225, 0.0, 0.04, -0.5, 0.3, 'accent', (1, 1))
    for sd in (-1, 1):
        for z in (-0.4, 0.2): m.block(sd * 0.2 - 0.02, sd * 0.2 + 0.02, -0.22, -0.1, z - 0.02, z + 0.02, 'metal', (1.6, 1))  # legs
        m.gunpod(sd * 0.1, -0.13, 0.2, 0.45, 0.04, 0.2, twin=False)
        m.engine(sd * 0.12, 0.0, -0.55, 0.07, 0.08, 0.1)

def heavy_p(m):    # missile truck: a slab hull carrying two big missile racks
    m.block(-0.2, 0.2, -0.08, 0.06, -0.6, 0.4)
    m.block(-0.2, 0.2, -0.08, 0.06, 0.4, 0.6, 'hull', (0.5, 0.5), (0, -0.02))
    m.block(-0.08, 0.08, 0.06, 0.13, 0.25, 0.45, 'glass', (0.7, 0.5))
    for sd in (-1, 1):
        xb(m, sd * 0.06, sd * 0.32, 0.06, 0.16, -0.45, 0.15, 'metal')                                # the rack
        for k in range(3):
            x = sd * (0.1 + k * 0.08)
            m.block(x - 0.025, x + 0.025, 0.16, 0.2, -0.4, 0.15, 'hull', (0.4, 0.4))
            m.block(x - 0.01, x + 0.01, 0.17, 0.19, 0.15, 0.2, 'accent')
        m.plate(sd, 0.2, -0.55, -0.3, 0.42, -0.6, -0.45, -0.02, 0.018)
        m.engine(sd * 0.1, -0.01, -0.6, 0.07, 0.06, 0.1)

# Medium
def corvette_l(m): # needle gunship: a slim hull, one big bow turret and forward-swept fins
    m.block(-0.13, 0.13, -0.09, 0.07, -0.8, 0.5)
    m.block(-0.13, 0.13, -0.09, 0.07, 0.5, 0.95, 'hull', (0.2, 0.4), (0, -0.03))
    m.block(-0.08, 0.08, 0.07, 0.16, -0.5, -0.15, 'hull', (0.8, 1))
    m.block(-0.06, 0.06, 0.12, 0.15, -0.16, -0.13, 'glass')
    m.turret(0, 0.07, 0.3, 0.1, 0.4)
    for sd in (-1, 1):
        m.plate(sd, 0.12, -0.6, -0.35, 0.45, -0.35, -0.2, -0.02, 0.02)                              # forward-swept
        xb(m, sd * 0.43, sd * 0.47, -0.04, 0.0, -0.36, -0.18, 'accent')
        m.engine(sd * 0.07, -0.01, -0.8, 0.06, 0.07, 0.14)

def corvette_m(m): # ring-drive: a compact hull pushing a big glowing drive ring
    m.block(-0.18, 0.18, -0.1, 0.08, -0.4, 0.45)
    m.block(-0.18, 0.18, -0.1, 0.08, 0.45, 0.85, 'hull', (0.35, 0.45), (0, -0.03))
    m.block(-0.1, 0.1, 0.08, 0.17, -0.2, 0.2, 'hull', (0.8, 1))
    m.block(-0.08, 0.08, 0.12, 0.16, 0.2, 0.23, 'glass')
    m.turret(0, 0.08, 0.5, 0.08, 0.28)
    m.ring(-0.65, 0.3, 0.06, 16, 'metal', 0.1)                                                     # the drive ring
    m.ring(-0.65, 0.3, 0.035, 16, 'glow', 0.11)
    for a in (0, math.pi / 2, math.pi, 3 * math.pi / 2):
        cx, cy = 0.2 * math.cos(a), 0.2 * math.sin(a)
        m.block(cx - 0.025, cx + 0.025, cy - 0.025, cy + 0.025, -0.65, -0.4, 'metal')
    m.block(-0.185, 0.185, -0.04, 0.0, -0.35, 0.4, 'accent')

def corvette_n(m): # manta: a flat ray hull with a turret on its hump and a whip tail
    m.block(-0.15, 0.15, -0.06, 0.12, -0.5, 0.6, 'hull', (0.5, 0.6))
    for sd in (-1, 1):
        m.plate(sd, 0.14, -0.4, 0.5, 0.62, -0.25, 0.05, 0.0, 0.035)
        m.plate(sd, 0.14, 0.45, 0.65, 0.22, 0.6, 0.8, 0.0, 0.03)                                     # head lobes
        m.plate(sd, 0.4, -0.25, 0.05, 0.62, -0.25, -0.12, 0.036, 0.006, 'accent')
        m.engine(sd * 0.25, 0, -0.35, 0.06, 0.03, 0.1)
    m.turret(0, 0.12, 0.1, 0.09, 0.3)
    m.block(-0.06, 0.06, 0.1, 0.15, 0.35, 0.5, 'glass', (0.6, 0.5))
    m.block(-0.02, 0.02, -0.02, 0.02, -1.0, -0.5, 'metal', (2, 2))                                 # whip tail

def corvette_o(m): # sawback: a long blade hull with serrated edges and a dorsal gun ridge
    m.block(-0.16, 0.16, -0.08, 0.06, -0.75, 0.55)
    m.block(-0.16, 0.16, -0.08, 0.06, 0.55, 0.95, 'hull', (0.1, 0.4), (0, -0.02))
    for sd in (-1, 1):
        for k in range(5):
            z = -0.6 + k * 0.28
            m.block(sd * 0.16 - 0.02 if sd > 0 else -0.18, sd * 0.16 + 0.02 if sd > 0 else -0.14, -0.04, 0.02, z, z + 0.2, 'metal', (0.1, 0.4), (sd * 0.12, 0))  # teeth
        m.engine(sd * 0.08, -0.01, -0.75, 0.06, 0.06, 0.14)
    m.block(-0.06, 0.06, 0.06, 0.14, -0.6, 0.4, 'accent', (0.4, 0.4))                                # ridge
    m.turret(0, 0.12, -0.1, 0.07, 0.24)
    m.turret(0, 0.06, 0.45, 0.07, 0.24)
    m.block(-0.05, 0.05, 0.1, 0.15, 0.1, 0.25, 'glass', (0.7, 0.4))

def corvette_p(m): # hunter: a hexagonal hull, a big sensor dish under the bow and gun sponsons
    m.block(-0.22, 0.22, -0.1, 0.1, -0.65, 0.35, 'hull', (0.85, 0.85))
    m.block(-0.19, 0.19, -0.085, 0.085, 0.35, 0.7, 'hull', (0.45, 0.45))
    m.block(-0.1, 0.1, 0.1, 0.18, -0.35, 0.05, 'hull', (0.8, 1))
    m.block(-0.08, 0.08, 0.14, 0.17, 0.05, 0.08, 'glass')
    m.block(-0.14, 0.14, -0.22, -0.18, 0.25, 0.6, 'glass', (0.9, 0.9))                              # sensor dish
    m.block(-0.02, 0.02, -0.18, -0.1, 0.4, 0.45, 'metal')
    for sd in (-1, 1):
        m.block(sd * 0.25 - 0.05, sd * 0.25 + 0.05, -0.05, 0.05, -0.3, 0.2, 'metal')
        m.gunpod(sd * 0.25, 0.0, 0.2, 0.3, 0.04, 0.22)
        xb(m, sd * 0.22, sd * 0.225, -0.02, 0.02, -0.6, 0.3, 'accent')
        m.engine(sd * 0.11, 0, -0.65, 0.07, 0.07, 0.12)

def frigate_l(m):  # escort carrier: a hull with two side hangar pods, open at the bow
    m.block(-0.18, 0.18, -0.1, 0.1, -0.95, 0.5)
    m.block(-0.18, 0.18, -0.1, 0.1, 0.5, 0.95, 'hull', (0.3, 0.5), (0, -0.03))
    m.block(-0.1, 0.1, 0.1, 0.22, -0.55, -0.1, 'hull', (0.8, 1))
    m.block(-0.08, 0.08, 0.16, 0.21, -0.1, -0.07, 'glass')
    m.turret(0, 0.1, 0.35, 0.09, 0.3)
    for sd in (-1, 1):
        x = sd * 0.38
        m.block(x - 0.14, x + 0.14, -0.12, 0.08, -0.7, 0.4, 'hull', over={1: 'void'})                  # hangar pods
        m.block(x - 0.142, x + 0.142, 0.06, 0.09, -0.6, 0.3, 'accent')
        xb(m, sd * 0.18, sd * 0.24, -0.04, 0.03, -0.4, 0.1, 'metal')
        m.engine(x, -0.02, -0.7, 0.08, 0.07, 0.12)
    m.engine(0, 0, -0.95, 0.09, 0.08, 0.14)

def frigate_m(m):  # cruciform: four broad fins in a cross, a turret at every tip
    m.block(-0.15, 0.15, -0.15, 0.15, -0.95, 0.55, 'hull', (0.9, 0.9))
    m.block(-0.15, 0.15, -0.15, 0.15, 0.55, 1.0, 'hull', (0.25, 0.25))
    m.block(-0.08, 0.08, 0.14, 0.2, 0.2, 0.5, 'glass', (0.7, 0.5))
    for sd in (-1, 1):
        m.plate(sd, 0.14, -0.9, -0.1, 0.5, -0.85, -0.45, 0.0, 0.025)
        m.turret(sd * 0.47, 0.02, -0.65, 0.06, 0.2)
        m.block(-0.025, 0.025, sd * 0.14 if sd > 0 else -0.5, 0.5 if sd > 0 else -0.14, -0.9, -0.1, 'hull', (1, 1), (0, 0))  # vertical fins
        m.block(-0.027, 0.027, sd * 0.3 if sd > 0 else -0.36, 0.36 if sd > 0 else -0.3, -0.75, -0.3, 'accent')
    m.turret(0, 0.5, -0.6, 0.06, 0.2)
    m.ring(0.0, 0.17, 0.03, 12, 'accent', 0.03)
    m.engine(0, 0, -0.95, 0.1, 0.1, 0.14)

def frigate_n(m):  # tower frigate: a tall narrow hull, three tiers stacked like a lying skyscraper
    m.block(-0.14, 0.14, -0.3, 0.3, -0.85, 0.5)
    m.block(-0.14, 0.14, -0.3, 0.3, 0.5, 0.85, 'hull', (0.5, 0.5), (0, -0.04))
    for y in (-0.15, 0.0, 0.15): m.block(-0.145, 0.145, y - 0.012, y + 0.012, -0.75, 0.45, 'accent')
    for y in (-0.22, 0.08):
        for sd in (-1, 1):
            for z in (-0.5, -0.1, 0.3): xb(m, sd * 0.14, sd * 0.15, y, y + 0.05, z, z + 0.12, 'glass')  # windows
    m.block(-0.08, 0.08, 0.3, 0.38, -0.5, 0.2, 'hull', (0.8, 1))
    m.turret(0, 0.38, -0.25, 0.07, 0.24)
    m.turret(0, 0.3, 0.45, 0.07, 0.24)
    for sd in (-1, 1): m.turret(sd * 0.14, -0.1, 0.1, 0.05, 0.18, twin=False)
    for y in (-0.15, 0.15): m.engine(0, y, -0.85, 0.09, 0.09, 0.12)

def frigate_o(m):  # pagoda: three tapering decks stacked up, each with a flared roof and a turret
    m.block(-0.28, 0.28, -0.14, 0.02, -0.95, 0.6)
    m.block(-0.28, 0.28, -0.14, 0.02, 0.6, 1.0, 'hull', (0.3, 0.6), (0, -0.03))
    for k, (w, y, z0, z1) in enumerate(((0.24, 0.02, -0.8, 0.35), (0.17, 0.17, -0.7, 0.1), (0.1, 0.32, -0.6, -0.15))):
        m.block(-w, w, y, y + 0.13, z0, z1, 'hull' if k % 2 == 0 else 'metal', (0.9, 1))
        m.block(-w - 0.06, w + 0.06, y + 0.13, y + 0.15, z0 - 0.04, z1 + 0.04, 'accent', (0.9, 1))   # flared roof
        m.turret(0, y + 0.15, z1 - 0.12, 0.07 - k * 0.01, 0.24 - k * 0.03)
    m.block(-0.08, 0.08, 0.38, 0.44, -0.15, -0.12, 'glass')
    m.block(-0.012, 0.012, 0.47, 0.7, -0.45, -0.41, 'metal')
    for x in (-0.15, 0, 0.15): m.engine(x, -0.06, -0.95, 0.07, 0.07, 0.14)

def frigate_p(m):  # lantern: a hull split around a caged, glowing reactor sphere
    for z0, z1 in ((-0.95, -0.25), (0.25, 0.95)):
        m.block(-0.18, 0.18, -0.12, 0.1, z0, z1, 'hull', (0.85, 0.9) if z0 < 0 else (0.3, 0.5))
    m.egg(0.22, 0.22, -0.28, 0.28, 'glow', taper=0.5)                                               # the reactor
    for a in (0, math.pi / 3, 2 * math.pi / 3, math.pi, 4 * math.pi / 3, 5 * math.pi / 3):          # the cage
        cx, cy = 0.25 * math.cos(a), 0.25 * math.sin(a)
        m.block(cx - 0.02, cx + 0.02, cy - 0.02, cy + 0.02, -0.3, 0.3, 'metal')
    m.ring(0.0, 0.26, 0.03, 12, 'accent', 0.03)
    m.block(-0.1, 0.1, 0.1, 0.2, -0.75, -0.4, 'hull', (0.8, 1))
    m.block(-0.08, 0.08, 0.15, 0.19, -0.4, -0.37, 'glass')
    m.turret(0, 0.1, 0.55, 0.09, 0.3)
    for sd in (-1, 1): m.turret(sd * 0.17, 0.0, -0.6, 0.05, 0.18)
    for x in (-0.1, 0.1): m.engine(x, -0.01, -0.95, 0.08, 0.08, 0.14)

def gunboat_l(m):  # quad cannon: four great barrels in a square, braced by a heavy collar
    m.block(-0.32, 0.32, -0.2, 0.14, -0.75, 0.05)
    m.block(-0.36, 0.36, -0.24, 0.18, -0.05, 0.25, 'metal')                                         # collar
    m.block(-0.37, 0.37, 0.12, 0.16, -0.03, 0.23, 'accent')
    for x in (-0.17, 0.17):
        for y in (-0.1, 0.05):
            m.block(x - 0.07, x + 0.07, y - 0.06, y + 0.06, 0.25, 0.85, 'metal', (0.85, 0.85))
            m.block(x - 0.035, x + 0.035, y - 0.03, y + 0.03, 0.85, 0.87, 'void')
    m.block(-0.14, 0.14, 0.14, 0.26, -0.65, -0.3, 'hull', (0.85, 1))
    m.block(-0.11, 0.11, 0.19, 0.24, -0.3, -0.27, 'glass')
    for sd in (-1, 1): m.engine(sd * 0.18, -0.03, -0.75, 0.1, 0.1, 0.14)

def gunboat_m(m):  # siege tower: turrets stacked on stepped decks, one above the other
    m.block(-0.32, 0.32, -0.14, 0.06, -0.7, 0.55)
    m.block(-0.32, 0.32, -0.14, 0.06, 0.55, 0.75, 'hull', (0.8, 0.6), (0, -0.03))
    m.block(-0.24, 0.24, 0.06, 0.2, -0.55, 0.3, 'hull', (0.95, 1))
    m.block(-0.16, 0.16, 0.2, 0.34, -0.45, 0.0, 'hull', (0.9, 1))
    m.block(-0.1, 0.1, 0.34, 0.44, -0.4, -0.2, 'hull', (0.8, 1))
    m.block(-0.08, 0.08, 0.38, 0.42, -0.2, -0.18, 'glass')
    m.turret(0, 0.06, 0.5, 0.1, 0.3)
    m.turret(0, 0.2, 0.2, 0.09, 0.28)
    m.turret(0, 0.34, -0.05, 0.08, 0.24)
    for sd in (-1, 1):
        xb(m, sd * 0.32, sd * 0.36, -0.12, 0.04, -0.6, 0.5, 'accent')
        m.engine(sd * 0.17, -0.04, -0.7, 0.1, 0.08, 0.14)

def gunboat_n(m):  # shield wall: a huge armoured front plate with gun ports, a small body behind
    m.block(-0.48, 0.48, -0.28, 0.24, 0.25, 0.45, 'hull', (0.9, 0.85))                              # the wall
    m.block(-0.485, 0.485, -0.05, -0.01, 0.27, 0.43, 'accent')
    for x in (-0.3, 0.0, 0.3):
        for y in (-0.16, 0.1): m.block(x - 0.05, x + 0.05, y - 0.03, y + 0.03, 0.45, 0.47, 'void')       # gun ports
    m.block(-0.2, 0.2, -0.12, 0.08, -0.75, 0.25)
    m.block(-0.1, 0.1, 0.08, 0.2, -0.55, -0.2, 'hull', (0.85, 1))
    m.block(-0.08, 0.08, 0.15, 0.19, -0.2, -0.17, 'glass')
    m.turret(0, 0.24, 0.32, 0.08, 0.26)
    for sd in (-1, 1):
        xb(m, sd * 0.2, sd * 0.42, -0.05, 0.02, -0.1, 0.25, 'metal', (1, 1))
        m.engine(sd * 0.1, -0.02, -0.75, 0.08, 0.08, 0.12)

def gunboat_o(m):  # gatling: a huge rotary barrel cluster with an ammunition drum behind
    m.block(-0.28, 0.28, -0.16, 0.1, -0.75, 0.0)
    m.egg(0.24, 0.24, -0.1, 0.3, 'metal', taper=0.8)                                                # the drum
    m.ring(0.1, 0.24, 0.03, 12, 'accent', 0.03)
    for k in range(6):
        a = 2 * math.pi * k / 6
        cx, cy = 0.12 * math.cos(a), 0.12 * math.sin(a) - 0.02
        m.block(cx - 0.03, cx + 0.03, cy - 0.03, cy + 0.03, 0.2, 0.95, 'metal')
    m.ring(0.6, 0.15, 0.03, 10, 'metal', 0.03, y=-0.02)
    m.ring(0.92, 0.15, 0.03, 10, 'hull', 0.03, y=-0.02)
    m.block(-0.12, 0.12, 0.1, 0.22, -0.6, -0.25, 'hull', (0.85, 1))
    m.block(-0.09, 0.09, 0.15, 0.2, -0.25, -0.22, 'glass')
    for sd in (-1, 1):
        m.block(sd * 0.3 - 0.06, sd * 0.3 + 0.06, -0.14, 0.04, -0.7, -0.1, 'metal')               # ammo feeds
        m.engine(sd * 0.15, -0.03, -0.75, 0.09, 0.08, 0.14)

def gunboat_p(m):  # lance battery: a wide flat hull carrying three long barrels side by side
    m.block(-0.4, 0.4, -0.12, 0.05, -0.7, 0.3, 'hull', (0.9, 1))
    m.block(-0.4, 0.4, -0.12, 0.05, 0.3, 0.5, 'hull', (0.85, 0.6), (0, -0.02))
    for x in (-0.24, 0.0, 0.24):
        m.block(x - 0.06, x + 0.06, 0.05, 0.15, -0.5, 0.1, 'metal')
        m.block(x - 0.035, x + 0.035, 0.07, 0.13, 0.1, 0.95, 'metal')
        m.ring(0.5, 0.06, 0.02, 8, 'accent', 0.02, x=x, y=0.1)
    m.block(-0.1, 0.1, 0.15, 0.24, -0.65, -0.45, 'hull', (0.85, 1))
    m.block(-0.08, 0.08, 0.18, 0.22, -0.45, -0.43, 'glass')
    for sd in (-1, 1):
        xb(m, sd * 0.4, sd * 0.44, -0.1, 0.03, -0.65, 0.4, 'accent')
        for x in (0.12, 0.3): m.engine(sd * x, -0.03, -0.7, 0.07, 0.06, 0.12)

# Large
def destroyer_l(m):  # serpent: a long segmented body that weaves side to side, a fanged head
    segs = [(-1.4, -1.0, -0.06), (-1.0, -0.6, 0.06), (-0.6, -0.2, 0.08), (-0.2, 0.2, -0.04), (0.2, 0.6, -0.08), (0.6, 0.95, 0.0)]
    for k, (z0, z1, x) in enumerate(segs):
        w = 0.17 + 0.03 * min(k, 3)
        m.block(x - w, x + w, -0.12, 0.1, z0 + 0.02, z1, 'hull', (0.9, 0.9))
        m.block(x - w * 0.5, x + w * 0.5, 0.1, 0.15, z0 + 0.06, z1 - 0.06, 'accent' if k % 2 else 'metal', (0.8, 1))
        if 1 <= k <= 4: m.turret(x, 0.15, (z0 + z1) / 2, 0.07, 0.22)
    m.block(-0.25, 0.25, -0.13, 0.12, 0.95, 1.4, 'hull', (0.3, 0.4), (0, -0.03))                     # head
    m.block(-0.12, 0.12, 0.08, 0.16, 1.0, 1.25, 'glass', (0.6, 0.5))
    for sd in (-1, 1): m.spike(sd * 0.16, -0.1, 1.1, 0.03, 0.4, 'metal', -0.04, sd * 0.02)           # fangs
    m.engine(-0.06, 0, -1.4, 0.1, 0.09, 0.12)

def destroyer_m(m):  # split blade: two diverging blades around a glowing core, an engine block behind
    m.block(-0.32, 0.32, -0.14, 0.12, -1.4, -0.6, 'metal')
    m.block(-0.2, 0.2, 0.12, 0.24, -1.3, -0.75, 'hull', (0.85, 1))
    m.block(-0.15, 0.15, 0.18, 0.23, -0.75, -0.72, 'glass')
    for sd in (-1, 1):
        m.block(sd * 0.2 - 0.1, sd * 0.2 + 0.1, -0.1, 0.08, -0.6, 0.8, 'hull', (0.9, 1), (sd * 0.15, 0))   # blades
        m.block(sd * 0.35 - 0.1, sd * 0.35 + 0.1, -0.1, 0.08, 0.8, 1.35, 'hull', (0.1, 0.4), (sd * 0.05, -0.02))
        m.block(sd * 0.25 - 0.012, sd * 0.25 + 0.012, 0.08, 0.1, -0.5, 0.7, 'accent', (1, 1), (sd * 0.13, 0))
        m.turret(sd * 0.25, 0.08, -0.2, 0.08, 0.26)
        m.engine(sd * 0.17, -0.01, -1.4, 0.1, 0.1, 0.12)
    m.egg(0.12, 0.12, -0.55, 0.55, 'glow', taper=0.4)                                               # core
    m.ring(-0.3, 0.14, 0.025, 10, 'metal', 0.02)
    m.ring(0.3, 0.14, 0.025, 10, 'metal', 0.02)

def destroyer_n(m):  # cruiser: a classic naval hull, three turrets in line and a tall bridge
    m.block(-0.24, 0.24, -0.16, 0.06, -1.35, 0.6)
    m.block(-0.24, 0.24, -0.16, 0.06, 0.6, 1.4, 'hull', (0.15, 0.6), (0, 0.02))
    m.block(-0.25, 0.25, -0.02, 0.01, -1.3, 0.9, 'accent', (0.5, 1))                               # waterline band
    m.block(-0.14, 0.14, 0.06, 0.2, -0.55, 0.05, 'hull', (0.9, 1))
    m.block(-0.1, 0.1, 0.2, 0.34, -0.45, -0.1, 'hull', (0.85, 1))
    m.block(-0.08, 0.08, 0.34, 0.44, -0.38, -0.2, 'hull', (0.8, 1))
    m.block(-0.07, 0.07, 0.38, 0.43, -0.2, -0.18, 'glass')
    m.block(-0.012, 0.012, 0.44, 0.66, -0.35, -0.31, 'metal')
    m.block(-0.05, 0.05, 0.2, 0.38, -0.9, -0.7, 'metal', (0.7, 1))                                 # funnel
    m.turret(0, 0.06, 0.35, 0.11, 0.36)
    m.turret(0, 0.12, 0.75, 0.1, 0.34)
    m.turret(0, 0.06, -1.1, 0.1, 0.32)
    for sd in (-1, 1): m.turret(sd * 0.17, 0.06, -0.3, 0.05, 0.16, twin=False)
    for x in (-0.12, 0.12): m.engine(x, -0.05, -1.35, 0.09, 0.08, 0.14)

def destroyer_o(m):  # coil lance: a long rod wrapped in coil rings, broad radiator vanes at the stern
    m.block(-0.1, 0.1, -0.1, 0.1, -1.3, 1.1, 'metal')
    m.block(-0.1, 0.1, -0.1, 0.1, 1.1, 1.45, 'metal', (0.4, 0.4))
    m.block(-0.04, 0.04, -0.04, 0.04, 1.45, 1.5, 'glow')
    for z in (-0.2, 0.15, 0.5, 0.85): m.ring(z, 0.2, 0.05, 12, 'accent', 0.05)                     # coils
    m.block(-0.18, 0.18, -0.14, 0.16, -0.8, -0.4, 'hull', (0.9, 0.9))
    m.block(-0.12, 0.12, 0.16, 0.26, -0.75, -0.45, 'hull', (0.8, 1))
    m.block(-0.1, 0.1, 0.2, 0.25, -0.45, -0.42, 'glass')
    for sd in (-1, 1):
        m.plate(sd, 0.1, -1.3, -0.85, 0.65, -1.2, -1.0, 0.0, 0.02, 'metal')                          # radiators
        for k in range(3): xb(m, sd * (0.2 + k * 0.14), sd * (0.25 + k * 0.14), 0.02, 0.03, -1.2 + k * 0.03, -0.95 - k * 0.02, 'glow')
        m.turret(sd * 0.18, 0.0, -0.6, 0.06, 0.2)
    m.engine(0, 0, -1.3, 0.1, 0.1, 0.12)

def destroyer_p(m):  # reaver: a hull with a downward hooked ram, a dorsal sail and bristling spikes
    m.block(-0.24, 0.24, -0.12, 0.1, -1.3, 0.6)
    m.block(-0.24, 0.24, -0.12, 0.1, 0.6, 1.1, 'hull', (0.5, 0.6), (0, -0.05))
    m.block(-0.12, 0.12, -0.2, 0.0, 1.0, 1.45, 'metal', (0.2, 0.4), (0, -0.15))                        # hooked ram
    m.fin(0, 0.1, 0.4, -1.1, -0.2, 0.025, 'hull', 0.35)                                             # sail
    m.fin(0, 0.12, 0.36, -1.0, -0.3, 0.027, 'accent', 0.3)
    m.block(-0.08, 0.08, 0.1, 0.18, 0.45, 0.75, 'glass', (0.7, 0.5))
    for sd in (-1, 1):
        for z in (-0.9, -0.4, 0.1): m.spike(sd * 0.24, 0.0, z, 0.03, 0.25, 'metal', 0.02, sd * 0.12)
        m.turret(sd * 0.15, 0.1, 0.35, 0.07, 0.24)
    for x in (-0.15, 0, 0.15): m.engine(x, -0.01, -1.3, 0.07, 0.08, 0.12)

def battleship_l(m):  # sponson dreadnought: a long hull with six great side sponsons
    m.block(-0.36, 0.36, -0.18, 0.1, -1.4, 0.8)
    m.block(-0.36, 0.36, -0.18, 0.1, 0.8, 1.45, 'hull', (0.25, 0.5), (0, -0.04))
    m.block(-0.22, 0.22, 0.1, 0.26, -0.9, 0.2, 'hull', (0.9, 1))
    m.block(-0.14, 0.14, 0.26, 0.42, -0.75, -0.15, 'hull', (0.85, 1))
    m.block(-0.11, 0.11, 0.34, 0.4, -0.15, -0.12, 'glass')
    m.block(-0.02, 0.02, 0.42, 0.7, -0.6, -0.55, 'metal')
    for sd in (-1, 1):
        for z in (-0.95, -0.35, 0.25):
            m.block(sd * 0.45 - 0.11, sd * 0.45 + 0.11, -0.16, 0.04, z - 0.18, z + 0.18, 'metal', (0.85, 0.85))  # sponsons
            m.turret(sd * 0.45, 0.04, z, 0.09, 0.3)
        xb(m, sd * 0.36, sd * 0.37, -0.1, 0.06, -1.3, 1.0, 'accent')
    m.turret(0, 0.1, 0.55, 0.13, 0.42)
    m.turret(0, 0.1, 1.0, 0.1, 0.34)
    m.block(-0.4, 0.4, -0.22, 0.14, -1.6, -1.4, 'metal')
    for x in (-0.27, -0.09, 0.09, 0.27): m.engine(x, -0.04, -1.6, 0.08, 0.1, 0.12)

def battleship_m(m):  # crown: a ring of tall spires around the bridge, set on a broad hull
    m.egg(0.45, 0.2, -1.45, 1.4, 'hull', taper=0.3, mid=0.45)
    m.block(-0.3, 0.3, 0.1, 0.22, -0.9, 0.2, 'hull', (0.85, 1))
    m.block(-0.14, 0.14, 0.22, 0.4, -0.55, -0.15, 'hull', (0.8, 1))
    m.block(-0.12, 0.12, 0.34, 0.39, -0.15, -0.12, 'glass')
    for k in range(7):                                                                              # the crown
        a = 2 * math.pi * k / 7
        cx, cz = 0.32 * math.cos(a), -0.35 + 0.32 * math.sin(a)
        h = 0.65 if k % 2 == 0 else 0.5
        m.block(cx - 0.035, cx + 0.035, 0.22, h, cz - 0.035, cz + 0.035, 'metal', (0.2, 1))
        m.block(cx - 0.04, cx + 0.04, 0.3, 0.34, cz - 0.04, cz + 0.04, 'accent')
    m.turret(0, 0.18, 0.55, 0.13, 0.42)
    m.turret(0, 0.14, 1.0, 0.1, 0.32)
    for sd in (-1, 1):
        for z in (-1.0, 0.4): m.turret(sd * 0.32, 0.08, z, 0.07, 0.22)
    for x in (-0.25, 0, 0.25): m.engine(x, 0, -1.45, 0.1, 0.1, 0.12)

def battleship_n(m):  # twin deck: two great hulls stacked, joined by armoured pylons, guns on both
    for y0, y1, w, z0, z1 in ((-0.48, -0.24, 0.42, -1.35, 0.9), (0.06, 0.26, 0.3, -1.2, 0.7)):
        m.block(-w, w, y0, y1, z0, z1)
        m.block(-w, w, y0, y1, z1, z1 + 0.45, 'hull', (0.3, 0.6), (0, -0.02))
        m.block(-w - 0.005, w + 0.005, y1 - 0.06, y1 - 0.03, z0 + 0.1, z1, 'accent')
    for z in (-0.8, -0.1, 0.5): m.block(-0.1, 0.1, -0.24, 0.06, z - 0.1, z + 0.1, 'metal')        # pylons
    m.block(-0.14, 0.14, 0.26, 0.4, -0.85, -0.35, 'hull', (0.8, 1))
    m.block(-0.11, 0.11, 0.33, 0.38, -0.35, -0.32, 'glass')
    m.turret(0, 0.26, 0.2, 0.12, 0.38)
    m.turret(0, 0.26, 0.75, 0.1, 0.32)
    for sd in (-1, 1):
        for z in (-0.6, 0.3): m.turret(sd * 0.36, -0.24, z, 0.08, 0.26)                             # ventral guns hang below
    for x, y in ((-0.2, -0.36), (0.2, -0.36), (0, 0.16)): m.engine(x, y, -1.35 if y < 0 else -1.2, 0.1, 0.09, 0.12)

def battleship_o(m):  # anvil: a vast flat forward deck over a narrow stern, a gun line along the face
    m.block(-0.62, 0.62, -0.14, 0.12, -0.2, 1.1, 'hull', (0.85, 0.8))                               # the anvil
    m.block(-0.62, 0.62, -0.14, 0.12, 1.1, 1.3, 'hull', (0.7, 0.5), (0, -0.03))
    m.block(-0.25, 0.25, -0.2, 0.08, -1.5, -0.2, 'hull', (1.5, 1))
    m.block(-0.63, 0.63, 0.0, 0.04, 0.0, 1.0, 'accent', (0.95, 1))
    for x in (-0.42, -0.14, 0.14, 0.42): m.turret(x, 0.12, 0.8, 0.1, 0.34)
    for x in (-0.3, 0.3): m.turret(x, 0.12, 0.2, 0.1, 0.3)
    m.block(-0.15, 0.15, 0.08, 0.3, -1.0, -0.3, 'hull', (0.85, 1))
    m.block(-0.1, 0.1, 0.3, 0.44, -0.9, -0.55, 'hull', (0.8, 1))
    m.block(-0.08, 0.08, 0.37, 0.42, -0.55, -0.52, 'glass')
    m.block(-0.015, 0.015, 0.44, 0.7, -0.8, -0.76, 'metal')
    for x in (-0.15, 0.15): m.engine(x, -0.06, -1.5, 0.1, 0.1, 0.14)

def battleship_p(m):  # star fortress: a cruciform hull, four armoured arms each ending in a turret block
    m.block(-0.3, 0.3, -0.2, 0.16, -1.2, 1.2, 'hull', (0.4, 0.6))
    m.block(-0.62, 0.62, -0.14, 0.1, -0.3, 0.2, 'hull', (0.85, 1))                                  # cross arms
    for x, z in ((-0.62, -0.05), (0.62, -0.05), (0, 1.2), (0, -1.2)):
        m.block(x - 0.13, x + 0.13, -0.18, 0.14, z - 0.15, z + 0.15, 'metal')
        m.turret(x, 0.14, z, 0.09, 0.3)
    m.block(-0.18, 0.18, 0.16, 0.32, -0.45, 0.2, 'hull', (0.85, 1))
    m.block(-0.12, 0.12, 0.32, 0.46, -0.35, 0.05, 'hull', (0.8, 1))
    m.block(-0.1, 0.1, 0.4, 0.45, 0.05, 0.08, 'glass')
    m.ring(-0.1, 0.35, 0.04, 16, 'accent', 0.03, y=0.1)
    for sd in (-1, 1): m.turret(sd * 0.32, 0.1, 0.6, 0.08, 0.26)
    m.block(-0.32, 0.32, -0.22, 0.16, -1.55, -1.35, 'metal')
    for x in (-0.2, 0, 0.2): m.engine(x, -0.03, -1.55, 0.09, 0.1, 0.12)

def carrier_l(m):  # silo carrier: a long cylinder of hangar drums, launch tubes open at the bow
    for z in (-1.1, -0.55, 0.0, 0.55):
        m.egg(0.42, 0.42, z - 0.28, z + 0.28, 'hull', taper=0.75)
        m.ring(z, 0.42, 0.04, 16, 'accent', 0.03)
    m.block(-0.2, 0.2, -0.2, 0.2, -1.3, 1.0, 'metal')
    for a in (0, math.pi / 2, math.pi, 3 * math.pi / 2):
        cx, cy = 0.22 * math.cos(a), 0.22 * math.sin(a)
        m.block(cx - 0.1, cx + 0.1, cy - 0.1, cy + 0.1, 0.8, 1.25, 'metal', over={1: 'void'})        # launch tubes
    m.block(-0.14, 0.14, 0.38, 0.52, -0.2, 0.25, 'hull', (0.8, 1))
    m.block(-0.11, 0.11, 0.45, 0.5, 0.25, 0.28, 'glass')
    m.turret(0, 0.42, -0.85, 0.07, 0.22)
    m.block(-0.3, 0.3, -0.3, 0.3, -1.55, -1.35, 'metal')
    for x, y in ((-0.15, -0.15), (0.15, -0.15), (-0.15, 0.15), (0.15, 0.15)): m.engine(x, y, -1.55, 0.09, 0.09, 0.1)

def carrier_m(m):  # swept-wing carrier: a spine with broad wings, racks of fighters slung under them
    m.block(-0.22, 0.22, -0.14, 0.14, -1.3, 0.9)
    m.block(-0.22, 0.22, -0.14, 0.14, 0.9, 1.35, 'hull', (0.3, 0.5), (0, -0.03))
    m.block(-0.12, 0.12, 0.14, 0.26, 0.2, 0.7, 'hull', (0.8, 1))
    m.block(-0.1, 0.1, 0.2, 0.25, 0.7, 0.73, 'glass')
    for sd in (-1, 1):
        m.plate(sd, 0.2, -1.1, 0.4, 1.0, -1.2, -0.65, 0.0, 0.035)
        m.plate(sd, 0.7, -1.15, -0.7, 1.0, -1.22, -1.0, 0.036, 0.006, 'accent')
        for k in range(4):                                                                          # slung fighters
            x, z = sd * (0.32 + k * 0.17), -0.4 - k * 0.17
            m.block(x - 0.04, x + 0.04, -0.12, -0.04, z - 0.15, z + 0.1, 'metal', (0.3, 0.5))
            m.block(x - 0.06, x + 0.06, -0.09, -0.07, z - 0.15, z - 0.05, 'metal')
        m.turret(sd * 0.22, 0.1, 0.9, 0.07, 0.22)
    for x in (-0.12, 0.12): m.engine(x, 0, -1.3, 0.1, 0.1, 0.12)

def carrier_n(m):  # honeycomb: a broad hull faced with a honeycomb of hangar cells
    m.block(-0.55, 0.55, -0.3, 0.2, -1.2, 0.6, 'hull', (0.95, 0.95))
    m.block(-0.55, 0.55, -0.3, 0.2, 0.6, 0.9, 'hull', (0.8, 0.8))
    for row, y in enumerate((-0.18, -0.02, 0.14)):                                                   # the cells
        for k in range(5 - row % 2):
            x = -0.36 + k * 0.18 + (0.09 if row % 2 else 0)
            m.block(x - 0.075, x + 0.075, y * 0.8 - 0.06, y * 0.8 + 0.06, 0.88, 0.92, 'metal', over={1: 'void'})
    for z in (-0.9, -0.5, -0.1, 0.3):
        for x in (-0.3, 0.0, 0.3): m.block(x - 0.08, x + 0.08, 0.2, 0.24, z - 0.12, z + 0.12, 'accent', (0.8, 0.8))   # roof hatches
    m.block(-0.12, 0.12, 0.24, 0.42, -0.95, -0.55, 'hull', (0.8, 1))
    m.block(-0.1, 0.1, 0.33, 0.39, -0.55, -0.52, 'glass')
    for sd in (-1, 1): m.turret(sd * 0.45, 0.2, -0.95, 0.07, 0.22)
    m.block(-0.45, 0.45, -0.26, 0.16, -1.45, -1.2, 'metal')
    for x in (-0.3, -0.1, 0.1, 0.3): m.engine(x, -0.05, -1.45, 0.08, 0.09, 0.1)

def carrier_o(m):  # trident carrier: three flight decks reaching forward from one broad stern
    m.block(-0.55, 0.55, -0.18, 0.1, -1.3, -0.5)
    for x, l in ((-0.38, 0.8), (0.0, 1.2), (0.38, 0.8)):
        m.block(x - 0.14, x + 0.14, -0.14, 0.06, -0.5, l)                                            # decks
        m.block(x - 0.1, x + 0.1, -0.1, 0.02, l, l + 0.02, 'void')
        for z in (-0.3, 0.1, 0.5):
            if z + 0.2 < l: m.block(x - 0.02, x + 0.02, 0.06, 0.07, z, z + 0.2, 'accent')
    m.block(-0.2, 0.2, 0.1, 0.3, -1.15, -0.65, 'hull', (0.85, 1))
    m.block(-0.13, 0.13, 0.3, 0.44, -1.05, -0.75, 'hull', (0.8, 1))
    m.block(-0.1, 0.1, 0.37, 0.42, -0.75, -0.72, 'glass')
    m.block(-0.012, 0.012, 0.44, 0.68, -1.0, -0.96, 'metal')
    for sd in (-1, 1): m.turret(sd * 0.45, 0.1, -0.9, 0.07, 0.22)
    m.block(-0.5, 0.5, -0.22, 0.12, -1.5, -1.3, 'metal')
    for x in (-0.33, -0.11, 0.11, 0.33): m.engine(x, -0.05, -1.5, 0.08, 0.09, 0.1)

def carrier_p(m):  # dome: a great armoured dome with launch rails radiating from its rim
    m.block(-0.6, 0.6, -0.25, -0.05, -1.0, 0.8, 'hull', (0.8, 0.8))                                  # base disc
    m.egg(0.5, 0.35, -0.85, 0.65, 'hull', y=0.0, taper=0.45)                                         # the dome
    m.egg(0.3, 0.2, -0.6, 0.4, 'glass', y=0.22, taper=0.45)
    for k in range(8):                                                                               # launch rails
        a = 2 * math.pi * k / 8 + math.pi / 8
        cx, cz = 0.62 * math.cos(a), -0.1 + 0.8 * math.sin(a)
        m.block(cx - 0.06, cx + 0.06, -0.2, -0.08, cz - 0.1, cz + 0.1, 'metal', over={1: 'void'})
        m.block(cx - 0.02, cx + 0.02, -0.08, -0.06, cz - 0.08, cz + 0.08, 'accent')
    m.block(-0.03, 0.03, 0.3, 0.65, -0.15, -0.05, 'metal', (0.3, 1))
    m.turret(0, -0.05, 0.75, 0.08, 0.26)
    m.block(-0.3, 0.3, -0.25, 0.05, -1.3, -1.0, 'metal')
    for x in (-0.2, 0, 0.2): m.engine(x, -0.1, -1.3, 0.09, 0.09, 0.1)

# ---------------------------------------------------------------- variants 17-21: five more designs per ship type (v0.88)
# Small
def scout_q(m):    # periscope: a low flat skimmer with a tall mast topped by a sensor ball
    m.block(-0.14, 0.14, -0.04, 0.03, -0.45, 0.3, 'hull', (0.8, 1))
    m.block(-0.14, 0.14, -0.04, 0.03, 0.3, 0.55, 'hull', (0.2, 0.6))
    m.block(-0.06, 0.06, 0.03, 0.08, 0.05, 0.3, 'glass', (0.6, 0.5))
    m.block(-0.015, 0.015, 0.03, 0.38, -0.2, -0.16, 'metal')                                       # the mast
    m.egg(0.06, 0.06, -0.24, -0.12, 'accent', y=0.42, taper=0.6)
    m.block(-0.02, 0.02, 0.4, 0.44, -0.12, -0.06, 'glow')
    for sd in (-1, 1): m.engine(sd * 0.08, -0.005, -0.45, 0.05, 0.03, 0.08)

def scout_r(m):    # twin-dish: a short body with two big dishes angled outward
    m.egg(0.08, 0.07, -0.4, 0.35, 'hull', taper=0.4)
    m.block(-0.05, 0.05, 0.05, 0.1, 0.05, 0.3, 'glass', (0.6, 0.4))
    for sd in (-1, 1):
        xb(m, sd * 0.07, sd * 0.2, -0.015, 0.015, -0.05, 0.05, 'metal')
        m.block(sd * 0.28 - 0.1, sd * 0.28 + 0.1, -0.1, 0.1, 0.0, 0.04, 'glass', (1.3, 1.3), (sd * 0.04, 0))  # dish
        m.block(sd * 0.28 - 0.015, sd * 0.28 + 0.015, -0.015, 0.015, 0.04, 0.16, 'accent')                     # feed horn
    m.engine(0, 0, -0.4, 0.06, 0.05, 0.1)

def scout_s(m):    # gyro: a pod hanging under a spinning rotor ring
    m.egg(0.08, 0.08, -0.35, 0.4, 'hull', taper=0.45)
    m.block(-0.05, 0.05, 0.04, 0.1, 0.1, 0.35, 'glass', (0.6, 0.4))
    m.block(-0.02, 0.02, 0.06, 0.22, -0.05, 0.0, 'metal')                                          # hub
    for k in range(10):                                                                            # the rotor (flat ring)
        a = 2 * math.pi * k / 10
        cx, cz = 0.3 * math.cos(a), -0.02 + 0.3 * math.sin(a)
        m.block(cx - 0.05, cx + 0.05, 0.22, 0.25, cz - 0.05, cz + 0.05, 'accent' if k % 2 else 'metal')
    m.fin(0, 0.05, 0.14, -0.35, -0.2, 0.01, 'hull', 0.4)
    m.engine(0, 0, -0.35, 0.05, 0.05, 0.08)

def scout_t(m):    # comet: a glowing head trailing a long tail of plates
    m.egg(0.1, 0.1, 0.1, 0.55, 'hull', taper=0.35, mid=0.4)
    m.block(-0.06, 0.06, -0.06, 0.06, 0.48, 0.58, 'glow', (0.5, 0.5))
    for k in range(5):                                                                              # the tail
        z, w = -0.05 - k * 0.13, 0.08 - k * 0.012
        m.block(-w, w, -w * 0.6, w * 0.6, z - 0.1, z, 'metal' if k % 2 else 'accent', (1.2, 1.2))
    for sd in (-1, 1): m.plate(sd, 0.08, 0.15, 0.35, 0.22, 0.05, 0.12, 0.0, 0.01, 'hull')
    m.engine(0, 0, -0.72, 0.035, 0.035, 0.06)

def scout_u(m):    # spider: a round body on six thin legs sweeping out and down
    m.egg(0.12, 0.09, -0.25, 0.3, 'hull', taper=0.5)
    m.block(-0.06, 0.06, 0.06, 0.11, 0.05, 0.25, 'glass', (0.6, 0.5))
    for k, z in enumerate((-0.15, 0.0, 0.15)):
        for sd in (-1, 1):
            xb(m, sd * 0.1, sd * 0.32, -0.02, 0.0, z - 0.015, z + 0.015, 'metal', (1, 1))            # upper leg
            xb(m, sd * 0.3, sd * 0.34, -0.2, 0.0, z - 0.015, z + 0.015, 'accent')                  # lower leg
    for sd in (-1, 1): m.spike(sd * 0.04, -0.02, 0.28, 0.012, 0.15, 'metal', -0.02, sd * 0.03)    # fangs
    m.engine(0, 0, -0.25, 0.05, 0.04, 0.08)

def fighter_q(m):  # Y-wing: a cockpit pod, a long neck and a crossbar carrying two engine nacelles
    m.egg(0.08, 0.07, 0.25, 0.7, 'hull', taper=0.35, mid=0.45)
    m.block(-0.05, 0.05, 0.05, 0.11, 0.35, 0.6, 'glass', (0.6, 0.4))
    m.block(-0.04, 0.04, -0.03, 0.03, -0.35, 0.3, 'metal')                                        # neck
    m.block(-0.36, 0.36, -0.025, 0.025, -0.3, -0.18, 'hull')                                       # crossbar
    for sd in (-1, 1):
        m.block(sd * 0.36 - 0.06, sd * 0.36 + 0.06, -0.06, 0.06, -0.6, 0.2, 'hull', (0.7, 0.7))      # nacelles
        m.block(sd * 0.36 - 0.062, sd * 0.36 + 0.062, 0.02, 0.04, -0.4, 0.0, 'accent')
        m.engine(sd * 0.36, 0, -0.6, 0.05, 0.05, 0.08)
    m.gunpod(0, -0.07, 0.35, 0.55, 0.03, 0.2)

def fighter_r(m):  # boomerang: one V-shaped wing with the cockpit at its point and guns at both tips
    for sd in (-1, 1):
        m.block(sd * 0.08 - 0.08, sd * 0.08 + 0.08, -0.04, 0.04, -0.15, 0.35, 'hull', (0.6, 0.8), (sd * -0.04, 0))
        m.plate(sd, 0.12, -0.2, 0.25, 0.62, -0.6, -0.42, 0.0, 0.04)                                  # the arms
        m.plate(sd, 0.4, -0.45, -0.25, 0.62, -0.62, -0.5, 0.041, 0.008, 'accent')
        m.gunpod(sd * 0.6, -0.04, -0.62, -0.38, 0.035, 0.25, twin=False)
        m.engine(sd * 0.12, 0, -0.18, 0.05, 0.04, 0.1)
    m.block(-0.06, 0.06, 0.04, 0.1, 0.05, 0.3, 'glass', (0.6, 0.4))

def fighter_s(m):  # diamond: a flat rhombus hull, a central cockpit and four corner fins
    m.block(-0.08, 0.08, -0.05, 0.05, -0.6, -0.1, 'hull', (6, 1))                                   # back half widens
    m.block(-0.48, 0.48, -0.05, 0.05, -0.1, 0.6, 'hull', (0.05, 0.6))                               # front half narrows
    m.block(-0.07, 0.07, 0.05, 0.13, -0.15, 0.2, 'glass', (0.7, 0.5))
    m.block(-0.3, 0.3, 0.05, 0.065, -0.12, -0.08, 'accent')
    for sd in (-1, 1):
        m.fin(sd * 0.42, 0.05, 0.18, -0.2, -0.02, 0.012, 'accent', 0.4)
        m.gunpod(sd * 0.25, -0.07, 0.0, 0.25, 0.03, 0.18, twin=False)
        m.engine(sd * 0.1, 0, -0.6, 0.05, 0.04, 0.08)

def fighter_t(m):  # tri-blade: three blade wings at 120 degrees around a slim fuselage
    m.block(-0.07, 0.07, -0.07, 0.07, -0.5, 0.35)
    m.block(-0.07, 0.07, -0.07, 0.07, 0.35, 0.7, 'hull', (0.1, 0.1))
    m.block(-0.05, 0.05, 0.06, 0.1, 0.1, 0.4, 'glass', (0.6, 0.4))
    for a in (math.pi / 2, math.pi / 2 + 2 * math.pi / 3, math.pi / 2 + 4 * math.pi / 3):
        ex, ey = 0.42 * math.cos(a), 0.42 * math.sin(a)
        m.block(min(0, ex) - 0.012, max(0, ex) + 0.012, min(0, ey) - 0.012, max(0, ey) + 0.012, -0.45, -0.05, 'hull', (1, 0.3), (0, 0))
        m.gunpod(ex, ey, -0.35, -0.1, 0.03, 0.2, twin=False)
    m.engine(0, 0, -0.5, 0.06, 0.06, 0.1)

def fighter_u(m):  # pod racer: two big engines out front pull a small cockpit on tethers
    for sd in (-1, 1):
        m.block(sd * 0.22 - 0.08, sd * 0.22 + 0.08, -0.08, 0.08, 0.0, 0.65, 'hull', (0.6, 0.6))      # engines
        m.block(sd * 0.22 - 0.082, sd * 0.22 + 0.082, -0.02, 0.02, 0.1, 0.5, 'accent')
        m.block(sd * 0.22 - 0.05, sd * 0.22 + 0.05, -0.05, 0.05, 0.65, 0.68, 'void')               # intakes
        m.engine(sd * 0.22, 0, 0.0, 0.06, 0.06, 0.06)
        xb(m, sd * 0.06, sd * 0.2, -0.008, 0.008, -0.35, 0.02, 'glow', (1, 1))                      # tethers
    m.block(-0.15, 0.15, -0.01, 0.01, 0.2, 0.26, 'glow')                                            # binder
    m.egg(0.07, 0.06, -0.6, -0.25, 'hull', taper=0.5)
    m.block(-0.045, 0.045, 0.03, 0.08, -0.45, -0.3, 'glass', (0.6, 0.5))

def heavy_q(m):    # cross gunship: a cruciform body, a gun pod at every wing tip
    m.block(-0.16, 0.16, -0.1, 0.1, -0.6, 0.4, 'hull', (0.8, 0.8))
    m.block(-0.16, 0.16, -0.1, 0.1, 0.4, 0.65, 'hull', (0.4, 0.4))
    m.block(-0.08, 0.08, 0.1, 0.17, 0.1, 0.45, 'glass', (0.6, 0.4))
    m.block(-0.55, 0.55, -0.025, 0.025, -0.3, -0.05, 'hull', (1, 1))                                # wings
    m.block(-0.025, 0.025, -0.45, 0.45, -0.3, -0.05, 'hull', (1, 1))
    for x, y in ((-0.55, 0), (0.55, 0), (0, 0.45), (0, -0.45)): m.gunpod(x, y, -0.35, 0.0, 0.045, 0.22)
    m.block(-0.162, 0.162, -0.02, 0.02, -0.55, 0.35, 'accent', (0.8, 1))
    m.engine(0, 0, -0.6, 0.1, 0.08, 0.12)

def heavy_r(m):    # siege gun: a wide body carrying one big dorsal cannon on a turret ring
    m.block(-0.26, 0.26, -0.1, 0.06, -0.55, 0.45, 'hull', (0.8, 0.8))
    m.block(-0.12, 0.12, -0.06, 0.04, 0.45, 0.6, 'hull', (0.6, 0.6))
    m.block(-0.08, 0.08, -0.02, 0.06, 0.4, 0.58, 'glass', (0.7, 0.5))
    m.ring(-0.1, 0.13, 0.03, 10, 'accent', 0.03, y=0.07)
    m.block(-0.1, 0.1, 0.06, 0.16, -0.25, 0.05, 'metal', (0.8, 0.8))                               # turret
    m.block(-0.03, 0.03, 0.1, 0.15, 0.05, 0.75, 'metal')                                            # the cannon
    m.block(-0.045, 0.045, 0.09, 0.16, 0.65, 0.72, 'metal')
    for sd in (-1, 1):
        m.plate(sd, 0.25, -0.5, -0.2, 0.4, -0.55, -0.4, -0.04, 0.02)
        m.engine(sd * 0.14, -0.02, -0.55, 0.07, 0.06, 0.1)

def heavy_s(m):    # armadillo: arched armour bands along the back, a blunt snout
    m.block(-0.2, 0.2, -0.1, 0.02, -0.6, 0.45, 'hull')
    m.block(-0.2, 0.2, -0.1, 0.02, 0.45, 0.62, 'hull', (0.5, 0.6), (0, -0.02))
    for k in range(6):                                                                              # the bands
        z = -0.55 + k * 0.17
        m.block(-0.22, 0.22, 0.02, 0.12, z, z + 0.14, 'accent' if k % 2 else 'hull', (0.85, 0.6))
    m.block(-0.07, 0.07, -0.02, 0.06, 0.45, 0.58, 'glass', (0.6, 0.6))
    for sd in (-1, 1): m.gunpod(sd * 0.2, -0.08, 0.2, 0.5, 0.04, 0.2)
    for sd in (-1, 1): m.engine(sd * 0.1, -0.04, -0.6, 0.07, 0.05, 0.1)

def heavy_t(m):    # catamaran bomber: two hulls joined by a broad wing with a bomb rack under it
    for sd in (-1, 1):
        x = sd * 0.28
        m.block(x - 0.08, x + 0.08, -0.08, 0.06, -0.55, 0.35)
        m.block(x - 0.08, x + 0.08, -0.08, 0.06, 0.35, 0.6, 'hull', (0.3, 0.5))
        m.engine(x, -0.01, -0.55, 0.06, 0.05, 0.1)
        m.fin(x, 0.06, 0.2, -0.55, -0.35, 0.012, 'accent', 0.4)
    m.block(-0.22, 0.22, -0.02, 0.02, -0.35, 0.1, 'hull')                                           # wing
    m.block(-0.07, 0.07, 0.02, 0.1, -0.1, 0.12, 'glass', (0.7, 0.5))
    for x in (-0.12, 0.0, 0.12): m.egg(0.03, 0.03, -0.3, 0.05, 'metal', x=x, y=-0.06, taper=0.4)   # bombs

def heavy_u(m):    # flying fortress: a long body bristling with small turrets above and below
    m.egg(0.18, 0.14, -0.65, 0.65, 'hull', taper=0.4, mid=0.5)
    m.block(-0.08, 0.08, 0.08, 0.15, 0.35, 0.55, 'glass', (0.6, 0.5))
    for z in (-0.3, 0.05): m.turret(0, 0.12, z, 0.05, 0.16)
    for sd in (-1, 1):
        m.plate(sd, 0.16, -0.25, 0.15, 0.5, -0.3, -0.05, 0.0, 0.025)
        m.turret(sd * 0.32, 0.025, -0.15, 0.04, 0.14, twin=False)
        m.engine(sd * 0.3, -0.02, -0.25, 0.04, 0.035, 0.08)
    m.engine(0, 0, -0.65, 0.07, 0.06, 0.1)

# Medium
def corvette_q(m): # hatchet: a slim hull with a broad axe-head blade at the bow
    m.block(-0.12, 0.12, -0.08, 0.06, -0.8, 0.4)
    m.block(-0.5, 0.5, -0.04, 0.03, 0.35, 0.65, 'hull', (0.3, 1))                                    # the axe head
    m.block(-0.5, 0.5, -0.04, 0.03, 0.65, 0.75, 'metal', (0.15, 0.8))
    m.block(-0.51, 0.51, -0.01, 0.01, 0.4, 0.62, 'accent', (0.3, 1))
    m.block(-0.08, 0.08, 0.06, 0.16, -0.4, -0.05, 'hull', (0.8, 1))
    m.block(-0.06, 0.06, 0.11, 0.15, -0.05, -0.02, 'glass')
    m.turret(0, 0.06, 0.1, 0.08, 0.26)
    for sd in (-1, 1): m.engine(sd * 0.07, -0.01, -0.8, 0.06, 0.06, 0.14)

def corvette_r(m): # searchlight: a hunter hull with two big glowing lamps on its shoulders
    m.block(-0.2, 0.2, -0.1, 0.06, -0.75, 0.45, 'hull', (0.85, 0.9))
    m.block(-0.2, 0.2, -0.1, 0.06, 0.45, 0.85, 'hull', (0.3, 0.5), (0, -0.03))
    m.block(-0.1, 0.1, 0.06, 0.16, -0.45, -0.05, 'hull', (0.8, 1))
    m.block(-0.08, 0.08, 0.11, 0.15, -0.05, -0.02, 'glass')
    for sd in (-1, 1):
        x = sd * 0.26
        m.block(x - 0.08, x + 0.08, 0.0, 0.14, 0.05, 0.3, 'metal', (0.9, 0.9))                       # lamp housing
        m.block(x - 0.06, x + 0.06, 0.02, 0.12, 0.3, 0.32, 'glow')                                   # lamp
        m.engine(sd * 0.1, -0.02, -0.75, 0.07, 0.06, 0.14)
    m.turret(0, 0.06, 0.4, 0.08, 0.26)

def corvette_s(m): # scorpion: a low body and a segmented tail arching over the back, a gun at its tip
    m.block(-0.22, 0.22, -0.1, 0.04, -0.5, 0.5, 'hull', (0.7, 0.8))
    m.block(-0.08, 0.08, 0.04, 0.1, 0.2, 0.45, 'glass', (0.7, 0.5))
    for sd in (-1, 1):
        m.spike(sd * 0.12, -0.04, 0.45, 0.05, 0.35, 'metal', 0.0, sd * 0.08)                       # claws
        m.engine(sd * 0.12, -0.03, -0.5, 0.06, 0.05, 0.12)
    segs = [(-0.55, 0.06), (-0.62, 0.2), (-0.6, 0.35), (-0.48, 0.48), (-0.3, 0.55)]                 # the tail
    for k, (z, y) in enumerate(segs):
        w = 0.08 - k * 0.008
        m.block(-w, w, y - w, y + w, z - 0.08, z + 0.08, 'accent' if k % 2 else 'hull')
    m.gunpod(0, 0.55, -0.22, -0.1, 0.04, 0.3, twin=False)

def corvette_t(m): # double-decker: two slim hulls stacked, joined by struts
    for y0 in (-0.2, 0.08):
        m.block(-0.12, 0.12, y0, y0 + 0.12, -0.75, 0.45)
        m.block(-0.12, 0.12, y0, y0 + 0.12, 0.45, 0.8, 'hull', (0.3, 0.5))
        m.engine(0, y0 + 0.06, -0.75, 0.07, 0.05, 0.12)
        m.block(-0.122, 0.122, y0 + 0.08, y0 + 0.1, -0.6, 0.3, 'accent')
    for z in (-0.5, -0.1, 0.3): m.block(-0.03, 0.03, -0.08, 0.08, z - 0.04, z + 0.04, 'metal')
    m.block(-0.07, 0.07, 0.2, 0.26, 0.2, 0.5, 'glass', (0.7, 0.5))
    for sd in (-1, 1): m.gunpod(sd * 0.15, -0.14, 0.2, 0.45, 0.035, 0.22)

def corvette_u(m): # rotary: a hull ringed by four weapon pods on short arms
    m.block(-0.14, 0.14, -0.14, 0.14, -0.75, 0.5, 'hull', (0.85, 0.85))
    m.block(-0.14, 0.14, -0.14, 0.14, 0.5, 0.8, 'hull', (0.3, 0.3))
    m.ring(-0.1, 0.16, 0.035, 12, 'accent', 0.06)
    for a in (math.pi / 4, 3 * math.pi / 4, 5 * math.pi / 4, 7 * math.pi / 4):
        cx, cy = 0.3 * math.cos(a), 0.3 * math.sin(a)
        xb(m, 0.12 * math.cos(a), cx, min(0.12 * math.sin(a), cy) - 0.015, max(0.12 * math.sin(a), cy) + 0.015, -0.15, -0.05, 'metal')
        m.gunpod(cx, cy, -0.3, 0.1, 0.045, 0.22)
    m.block(-0.07, 0.07, 0.12, 0.17, 0.2, 0.45, 'glass', (0.7, 0.5))
    m.engine(0, 0, -0.75, 0.09, 0.09, 0.14)

def frigate_q(m):  # comb: a slim hull with a row of tall radiator fins along its spine
    m.block(-0.18, 0.18, -0.12, 0.06, -0.95, 0.55)
    m.block(-0.18, 0.18, -0.12, 0.06, 0.55, 1.0, 'hull', (0.25, 0.5), (0, -0.03))
    for k in range(7):                                                                              # radiator fins
        z = -0.8 + k * 0.17
        m.block(-0.012, 0.012, 0.06, 0.3 - abs(k - 3) * 0.03, z, z + 0.1, 'accent' if k % 2 else 'metal')
    m.block(-0.08, 0.08, 0.06, 0.14, 0.55, 0.8, 'glass', (0.6, 0.6))
    for sd in (-1, 1):
        m.turret(sd * 0.12, 0.06, 0.3, 0.06, 0.22)
        m.plate(sd, 0.17, -0.95, -0.6, 0.38, -1.0, -0.85, -0.03, 0.02)
    for x in (-0.09, 0.09): m.engine(x, -0.03, -0.95, 0.07, 0.07, 0.14)

def frigate_r(m):  # trimaran: a central hull and two small gun hulls on long outriggers
    m.block(-0.15, 0.15, -0.1, 0.08, -0.95, 0.55)
    m.block(-0.15, 0.15, -0.1, 0.08, 0.55, 1.0, 'hull', (0.2, 0.5), (0, -0.03))
    m.block(-0.09, 0.09, 0.08, 0.2, -0.5, -0.1, 'hull', (0.8, 1))
    m.block(-0.07, 0.07, 0.14, 0.19, -0.1, -0.07, 'glass')
    m.turret(0, 0.08, 0.35, 0.08, 0.28)
    for sd in (-1, 1):
        x = sd * 0.48
        xb(m, sd * 0.15, x, -0.02, 0.02, -0.4, -0.25, 'metal')                                     # outriggers
        xb(m, sd * 0.15, x, -0.02, 0.02, 0.1, 0.2, 'metal')
        m.block(x - 0.07, x + 0.07, -0.08, 0.05, -0.65, 0.35, 'hull', (0.7, 0.7))
        m.block(x - 0.072, x + 0.072, 0.02, 0.04, -0.55, 0.2, 'accent')
        m.turret(x, 0.05, -0.05, 0.055, 0.2)
        m.engine(x, -0.01, -0.65, 0.05, 0.05, 0.1)
    m.engine(0, -0.01, -0.95, 0.08, 0.08, 0.14)

def frigate_s(m):  # pod string: a bare spine with three round pods slung beneath it
    m.block(-0.06, 0.06, 0.0, 0.1, -1.0, 0.9, 'metal')
    m.block(-0.14, 0.14, -0.04, 0.14, 0.75, 1.1, 'hull', (0.4, 0.5))
    m.block(-0.08, 0.08, 0.08, 0.14, 0.85, 1.05, 'glass', (0.6, 0.5))
    for k, z in enumerate((-0.55, -0.05, 0.45)):                                                      # pods
        m.egg(0.2, 0.17, z - 0.2, z + 0.2, 'hull', y=-0.12, taper=0.55)
        m.ring(z, 0.2, 0.025, 12, 'accent', 0.02, y=-0.12)
        m.block(-0.02, 0.02, -0.02, 0.02, z - 0.05, z + 0.05, 'metal')
    m.turret(0, 0.1, 0.2, 0.07, 0.24)
    m.turret(0, 0.1, -0.3, 0.07, 0.24)
    m.block(-0.18, 0.18, -0.08, 0.14, -1.2, -1.0, 'metal')
    for x in (-0.09, 0.09): m.engine(x, 0.03, -1.2, 0.07, 0.07, 0.12)

def frigate_t(m):  # bulwark: a thick armoured box, its flanks a grid of gun ports
    m.block(-0.3, 0.3, -0.16, 0.14, -0.9, 0.6)
    m.block(-0.3, 0.3, -0.16, 0.14, 0.6, 0.85, 'hull', (0.8, 0.6), (0, -0.03))
    for sd in (-1, 1):
        for z in (-0.65, -0.35, -0.05, 0.25):
            for y in (-0.08, 0.04): xb(m, sd * 0.3, sd * 0.31, y, y + 0.05, z, z + 0.12, 'void')    # gun ports
        xb(m, sd * 0.3, sd * 0.31, 0.1, 0.12, -0.8, 0.5, 'accent')
    m.block(-0.12, 0.12, 0.14, 0.26, -0.55, -0.15, 'hull', (0.8, 1))
    m.block(-0.1, 0.1, 0.2, 0.25, -0.15, -0.12, 'glass')
    m.turret(0, 0.14, 0.3, 0.09, 0.3)
    for x in (-0.15, 0.15): m.engine(x, -0.02, -0.9, 0.09, 0.09, 0.14)

def frigate_u(m):  # harpooner: a launcher hull with a huge barbed harpoon and a cable drum
    m.block(-0.2, 0.2, -0.12, 0.06, -0.95, 0.3)
    m.block(-0.2, 0.2, -0.12, 0.06, 0.3, 0.55, 'hull', (0.6, 0.6))
    m.block(-0.03, 0.03, -0.03, 0.03, 0.2, 1.1, 'metal')                                             # harpoon shaft
    m.block(-0.03, 0.03, -0.03, 0.03, 1.1, 1.3, 'metal', (0.1, 0.1))
    for sd in (-1, 1): m.block(sd * 0.03 - 0.01 if sd > 0 else -0.09, sd * 0.03 + 0.06 if sd > 0 else -0.02, -0.01, 0.01, 1.0, 1.12, 'accent', (0.2, 1), (sd * -0.03, 0))  # barbs
    m.ring(-0.35, 0.17, 0.05, 12, 'accent', 0.1)                                                     # cable drum
    m.block(-0.1, 0.1, 0.06, 0.18, -0.75, -0.5, 'hull', (0.8, 1))
    m.block(-0.08, 0.08, 0.12, 0.17, -0.5, -0.47, 'glass')
    for sd in (-1, 1): m.turret(sd * 0.14, 0.06, 0.0, 0.06, 0.2)
    for x in (-0.1, 0.1): m.engine(x, -0.03, -0.95, 0.08, 0.07, 0.14)

def gunboat_q(m):  # howitzer: one massive barrel raised at an angle on a wide carriage
    m.block(-0.38, 0.38, -0.14, 0.02, -0.75, 0.45, 'hull', (0.9, 0.9))
    m.block(-0.38, 0.38, -0.14, 0.02, 0.45, 0.6, 'hull', (0.8, 0.6))
    m.block(-0.18, 0.18, 0.02, 0.2, -0.45, 0.05, 'metal', (0.8, 0.8))                               # mount
    m.block(-0.07, 0.07, 0.12, 0.26, -0.2, 0.8, 'metal', (0.8, 0.8), (0, 0.4))                      # the raised barrel
    m.block(-0.09, 0.09, 0.5, 0.68, 0.72, 0.82, 'accent')
    m.block(-0.12, 0.12, 0.02, 0.14, -0.72, -0.5, 'hull', (0.85, 1))
    m.block(-0.1, 0.1, 0.08, 0.13, -0.5, -0.47, 'glass')
    for sd in (-1, 1):
        xb(m, sd * 0.38, sd * 0.42, -0.12, 0.0, -0.6, 0.4, 'accent')
        m.engine(sd * 0.2, -0.04, -0.75, 0.09, 0.07, 0.14)

def gunboat_r(m):  # flak tower: a tall tower of stacked flak turrets on a heavy base
    m.block(-0.34, 0.34, -0.14, 0.04, -0.7, 0.55, 'hull', (0.9, 0.9))
    for k in range(3):                                                                                # the tower
        w, y = 0.18 - k * 0.03, 0.04 + k * 0.13
        m.block(-w, w, y, y + 0.13, -0.4 + k * 0.05, 0.1 - k * 0.05, 'hull' if k % 2 else 'metal', (0.9, 0.95))
        for sd in (-1, 1): m.turret(sd * w, y + 0.06, -0.15, 0.04, 0.16)
    m.block(-0.08, 0.08, 0.43, 0.5, -0.25, -0.05, 'glass', (0.7, 0.6))
    m.turret(0, 0.04, 0.35, 0.08, 0.26)
    for sd in (-1, 1): m.engine(sd * 0.18, -0.04, -0.7, 0.09, 0.07, 0.14)

def gunboat_s(m):  # broadside barge: a long flat barge with gun ports all along both sides
    m.block(-0.3, 0.3, -0.12, 0.06, -0.85, 0.6)
    m.block(-0.3, 0.3, -0.12, 0.06, 0.6, 0.8, 'hull', (0.85, 0.5), (0, -0.03))
    for sd in (-1, 1):
        for z in (-0.65, -0.4, -0.15, 0.1, 0.35):
            m.block(sd * 0.3 - 0.03 if sd > 0 else -0.37, sd * 0.3 + 0.07 if sd > 0 else -0.27, -0.06, 0.0, z, z + 0.1, 'metal')
            m.block(sd * 0.37 - 0.01 if sd > 0 else -0.41, sd * 0.37 + 0.04 if sd > 0 else -0.36, -0.04, -0.02, z + 0.03, z + 0.07, 'metal')  # barrels
        xb(m, sd * 0.3, sd * 0.31, 0.02, 0.05, -0.8, 0.55, 'accent')
    m.block(-0.12, 0.12, 0.06, 0.18, -0.7, -0.35, 'hull', (0.85, 1))
    m.block(-0.1, 0.1, 0.12, 0.17, -0.35, -0.32, 'glass')
    for sd in (-1, 1): m.engine(sd * 0.15, -0.03, -0.85, 0.09, 0.07, 0.14)

def gunboat_t(m):  # drill: a conical drill ram ringed with cutting threads on a squat body
    m.block(-0.3, 0.3, -0.2, 0.16, -0.75, 0.1, 'hull', (0.9, 0.9))
    m.block(-0.24, 0.24, -0.22, 0.18, 0.1, 0.85, 'metal', (0.05, 0.05))                             # the drill cone
    for k, z in enumerate((0.2, 0.36, 0.52, 0.68)): m.ring(z, 0.2 - k * 0.045, 0.03, 10, 'accent', 0.02, y=-0.02)
    m.block(-0.12, 0.12, 0.16, 0.28, -0.6, -0.25, 'hull', (0.85, 1))
    m.block(-0.1, 0.1, 0.22, 0.27, -0.25, -0.22, 'glass')
    for sd in (-1, 1):
        m.turret(sd * 0.22, 0.16, -0.25, 0.06, 0.2)
        m.engine(sd * 0.16, -0.03, -0.75, 0.1, 0.09, 0.14)

def gunboat_u(m):  # beam emitter: a focusing dish and a glowing crystal mounted on a heavy base
    m.block(-0.32, 0.32, -0.16, 0.04, -0.75, 0.3, 'hull', (0.9, 0.9))
    m.block(-0.3, 0.3, -0.25, 0.25, 0.3, 0.38, 'metal', (1.15, 1.15))                               # the dish
    m.ring(0.4, 0.3, 0.035, 16, 'accent', 0.03)
    for a in (0, 2 * math.pi / 3, 4 * math.pi / 3):                                                  # focus struts
        cx, cy = 0.27 * math.cos(a + math.pi / 2), 0.27 * math.sin(a + math.pi / 2)
        m.block(min(cx, 0) - 0.012, max(cx, 0) + 0.012, min(cy, 0) - 0.012, max(cy, 0) + 0.012, 0.4, 0.75, 'metal', (0.1, 0.1))
    m.egg(0.07, 0.07, 0.6, 0.85, 'glow', taper=0.3)                                                   # crystal
    m.block(-0.12, 0.12, 0.04, 0.16, -0.6, -0.25, 'hull', (0.85, 1))
    m.block(-0.1, 0.1, 0.1, 0.15, -0.25, -0.22, 'glass')
    for sd in (-1, 1): m.engine(sd * 0.17, -0.05, -0.75, 0.09, 0.08, 0.14)

# Large
def destroyer_q(m):  # harrier: a lean hull with four swept wings in an X
    m.block(-0.18, 0.18, -0.14, 0.14, -1.35, 0.7, 'hull', (0.85, 0.85))
    m.block(-0.18, 0.18, -0.14, 0.14, 0.7, 1.4, 'hull', (0.1, 0.15))
    m.block(-0.1, 0.1, 0.12, 0.2, 0.3, 0.75, 'glass', (0.6, 0.5))
    for sx in (-1, 1):
        for sy in (-1, 1):
            m.plate(sx, 0.15, -1.2, -0.4, 0.75, -1.35, -1.0, sy * 0.1, 0.025, 'hull', sy * 0.55)
            m.gunpod(sx * 0.72, sy * 0.53, -1.3, -0.95, 0.05, 0.3)
    m.turret(0, 0.14, 0.1, 0.09, 0.32)
    m.block(-0.182, 0.182, -0.02, 0.02, -1.2, 0.6, 'accent', (0.8, 1))
    m.engine(0, 0, -1.35, 0.12, 0.12, 0.14)

def destroyer_r(m):  # tower bridge: a long hull with a tall bridge tower midships bristling with antennae
    m.block(-0.24, 0.24, -0.14, 0.06, -1.35, 0.7)
    m.block(-0.24, 0.24, -0.14, 0.06, 0.7, 1.4, 'hull', (0.2, 0.5), (0, -0.03))
    m.block(-0.13, 0.13, 0.06, 0.62, -0.4, -0.05, 'hull', (0.8, 0.85))                              # the tower
    for y in (0.2, 0.35, 0.5): m.block(-0.115, 0.115, y, y + 0.04, -0.06, -0.04, 'glass')
    for x in (-0.06, 0.0, 0.06): m.block(x - 0.008, x + 0.008, 0.6, 0.85 - abs(x) * 2, -0.25, -0.22, 'metal')  # antennae
    m.block(-0.25, 0.25, -0.02, 0.01, -1.3, 1.0, 'accent', (0.4, 1))
    for z in (0.35, 0.85): m.turret(0, 0.06, z, 0.1, 0.34)
    m.turret(0, 0.06, -0.9, 0.09, 0.3)
    for x in (-0.13, 0.13): m.engine(x, -0.04, -1.35, 0.09, 0.08, 0.14)

def destroyer_s(m):  # keel blade: a diamond cross-section, a deep keel below and a sharp crest above
    m.block(-0.22, 0.22, -0.06, 0.06, -1.3, 0.8)
    m.block(-0.22, 0.22, -0.06, 0.06, 0.8, 1.45, 'hull', (0.05, 0.4))
    m.block(-0.02, 0.02, -0.45, -0.06, -1.1, 0.9, 'hull', (1, 0.3), (0, 0.15))                      # keel
    m.block(-0.02, 0.02, 0.06, 0.35, -1.1, 0.5, 'hull', (1, 0.3), (0, -0.12))                        # crest
    m.block(-0.022, 0.022, -0.3, -0.27, -0.9, 0.5, 'accent')
    m.block(-0.06, 0.06, 0.06, 0.12, 0.5, 0.85, 'glass', (0.6, 0.5))
    for sd in (-1, 1): m.turret(sd * 0.13, 0.06, 0.2, 0.07, 0.26)
    for sd in (-1, 1): m.turret(sd * 0.13, 0.06, -0.6, 0.07, 0.26)
    for x in (-0.12, 0.12): m.engine(x, 0, -1.3, 0.08, 0.05, 0.14)

def destroyer_t(m):  # chain: three armoured modules in a line, linked by thin couplings
    for k, (z0, z1, w) in enumerate(((-1.35, -0.75, 0.28), (-0.6, 0.0, 0.25), (0.15, 0.85, 0.22))):
        m.block(-w, w, -0.14, 0.12, z0, z1, 'hull', (0.85, 0.85))
        m.block(-w - 0.005, w + 0.005, 0.04, 0.07, z0 + 0.08, z1 - 0.08, 'accent')
        if k: m.block(-0.05, 0.05, -0.05, 0.05, z0 - 0.15, z0, 'metal')                                # coupling
        m.turret(0, 0.12, (z0 + z1) / 2, 0.09, 0.3)
    m.block(-0.22, 0.22, -0.14, 0.12, 0.85, 1.25, 'hull', (0.3, 0.4))
    m.block(-0.08, 0.08, 0.1, 0.17, 0.85, 1.1, 'glass', (0.6, 0.5))
    for x in (-0.15, 0, 0.15): m.engine(x, -0.01, -1.35, 0.08, 0.08, 0.12)

def destroyer_u(m):  # sunburst: a central core with spikes radiating around it, a long engine spine behind
    m.block(-0.1, 0.1, -0.1, 0.1, -1.35, -0.2, 'metal')
    m.egg(0.3, 0.3, -0.35, 0.55, 'hull', taper=0.45)                                                   # core
    m.egg(0.14, 0.14, 0.4, 0.75, 'glow', taper=0.3)
    for k in range(8):                                                                                 # rays
        a = 2 * math.pi * k / 8
        m.spike(0.22 * math.cos(a), 0.22 * math.sin(a), 0.0, 0.05, 0.5 if k % 2 else 0.75, 'accent' if k % 2 else 'metal', 0.25 * math.sin(a), 0.25 * math.cos(a))
    m.block(-0.08, 0.08, 0.26, 0.33, -0.2, 0.15, 'glass', (0.6, 0.5))
    for sd in (-1, 1): m.plate(sd, 0.08, -1.3, -0.9, 0.35, -1.35, -1.15, 0.0, 0.02, 'metal')
    m.engine(0, 0, -1.35, 0.1, 0.1, 0.14)

def battleship_q(m):  # castle: a broad hull walled with crenellated ramparts, towers at the corners
    m.block(-0.45, 0.45, -0.2, 0.08, -1.3, 0.9)
    m.block(-0.45, 0.45, -0.2, 0.08, 0.9, 1.3, 'hull', (0.5, 0.6), (0, -0.04))
    for sd in (-1, 1):
        xb(m, sd * 0.42, sd * 0.47, 0.08, 0.2, -1.2, 0.85, 'hull')                                   # walls
        for k in range(8): xb(m, sd * 0.42, sd * 0.47, 0.2, 0.27, -1.15 + k * 0.27, -1.05 + k * 0.27, 'accent')  # crenels
    for x, z in ((-0.4, -1.2), (0.4, -1.2), (-0.4, 0.85), (0.4, 0.85)):
        m.block(x - 0.09, x + 0.09, 0.08, 0.42, z - 0.09, z + 0.09, 'hull', (0.85, 1))                  # towers
        m.block(x - 0.1, x + 0.1, 0.42, 0.46, z - 0.1, z + 0.1, 'accent')
    m.block(-0.18, 0.18, 0.08, 0.4, -0.6, -0.1, 'hull', (0.85, 1))                                     # keep
    m.block(-0.14, 0.14, 0.32, 0.38, -0.1, -0.07, 'glass')
    for z in (0.35, 0.75): m.turret(0, 0.08, z, 0.12, 0.38)
    m.turret(0, 0.4, -0.35, 0.09, 0.28)
    for x in (-0.25, 0, 0.25): m.engine(x, -0.06, -1.3, 0.1, 0.1, 0.14)

def battleship_r(m):  # twin lance: two giant cannons running over the whole hull, side by side
    m.block(-0.42, 0.42, -0.22, 0.04, -1.35, 0.9)
    m.block(-0.42, 0.42, -0.22, 0.04, 0.9, 1.25, 'hull', (0.6, 0.5), (0, -0.04))
    for sd in (-1, 1):
        x = sd * 0.2
        m.block(x - 0.1, x + 0.1, 0.04, 0.22, -1.1, 0.6, 'metal')                                    # breech housing
        m.block(x - 0.06, x + 0.06, 0.08, 0.18, 0.6, 1.65, 'metal')                                   # barrel
        for z in (0.8, 1.1, 1.4): m.ring(z, 0.09, 0.02, 8, 'accent', 0.025, x=x, y=0.13)
        m.block(x - 0.04, x + 0.04, 0.1, 0.16, 1.65, 1.67, 'glow')
    m.block(-0.1, 0.1, 0.22, 0.42, -0.9, -0.5, 'hull', (0.85, 1))
    m.block(-0.08, 0.08, 0.34, 0.4, -0.5, -0.47, 'glass')
    for sd in (-1, 1): m.turret(sd * 0.38, 0.04, -0.2, 0.07, 0.22)
    for x in (-0.3, -0.1, 0.1, 0.3): m.engine(x, -0.09, -1.35, 0.08, 0.1, 0.12)

def battleship_s(m):  # step pyramid: a vast stepped pyramid with turrets on its terraces and a glowing apex
    m.block(-0.62, 0.62, -0.22, -0.06, -1.2, 1.1, 'hull', (0.9, 1))
    m.block(-0.62, 0.62, -0.22, -0.06, 1.1, 1.35, 'hull', (0.6, 0.6), (0, -0.03))
    for k, (w, l) in enumerate(((0.52, 0.95), (0.4, 0.75), (0.28, 0.55), (0.16, 0.35))):              # terraces
        y = -0.06 + k * 0.13
        m.block(-w, w, y, y + 0.13, -l - 0.1, l - 0.1, 'hull' if k % 2 == 0 else 'metal', (0.95, 0.97))
        m.block(-w - 0.005, w + 0.005, y + 0.1, y + 0.125, -l - 0.08, l - 0.12, 'accent', (0.95, 0.97))
    m.block(-0.06, 0.06, 0.46, 0.62, -0.2, -0.05, 'glow', (0.3, 0.3))                                     # apex
    for x in (-0.46, 0.46): m.turret(x, 0.07, 0.1, 0.08, 0.26)
    for x in (-0.34, 0.34): m.turret(x, 0.2, -0.5, 0.08, 0.26)
    m.turret(0, 0.2, 0.5, 0.1, 0.32)
    m.block(-0.12, 0.12, 0.33, 0.4, 0.15, 0.2, 'glass')
    m.block(-0.5, 0.5, -0.22, 0.1, -1.45, -1.2, 'metal')
    for x in (-0.33, -0.11, 0.11, 0.33): m.engine(x, -0.06, -1.45, 0.08, 0.1, 0.12)

def battleship_t(m):  # hammerhead dreadnought: a long hull ending in a vast T-shaped gun head
    m.block(-0.3, 0.3, -0.18, 0.08, -1.35, 0.55)
    m.block(-0.85, 0.85, -0.18, 0.1, 0.55, 1.05, 'hull', (0.95, 0.85))                                  # the hammer
    m.block(-0.86, 0.86, 0.0, 0.03, 0.6, 1.0, 'accent')
    for x in (-0.65, -0.35, 0.35, 0.65): m.turret(x, 0.1, 0.8, 0.1, 0.32)
    for x in (-0.65, 0.65): m.block(x - 0.08, x + 0.08, -0.12, 0.04, 1.05, 1.08, 'void')
    m.block(-0.16, 0.16, 0.08, 0.3, -0.85, -0.2, 'hull', (0.85, 1))
    m.block(-0.12, 0.12, 0.3, 0.44, -0.75, -0.35, 'hull', (0.8, 1))
    m.block(-0.1, 0.1, 0.38, 0.43, -0.35, -0.32, 'glass')
    m.turret(0, 0.1, 0.2, 0.11, 0.36)
    for x in (-0.18, 0, 0.18): m.engine(x, -0.04, -1.35, 0.09, 0.1, 0.12)

def battleship_u(m):  # skyscraper: a tall vertical slab hull with rows of lit windows and guns on its ledges
    m.block(-0.22, 0.22, -0.35, 0.75, -1.25, 0.9, 'hull', (0.9, 0.95))
    m.block(-0.22, 0.22, -0.35, 0.75, 0.9, 1.3, 'hull', (0.5, 0.7), (0, -0.05))
    for y in (-0.2, 0.0, 0.2, 0.4, 0.6):
        for sd in (-1, 1): xb(m, sd * 0.22, sd * 0.225, y, y + 0.05, -1.1, 0.8, 'glass')                # window rows
    for sd in (-1, 1):
        for y, z in ((0.1, -0.4), (0.5, 0.2)):
            xb(m, sd * 0.22, sd * 0.34, y - 0.03, y, z - 0.15, z + 0.15, 'metal')                        # ledges
            m.turret(sd * 0.3, y, z, 0.06, 0.22)
    m.block(-0.012, 0.012, 0.75, 1.05, -0.6, -0.56, 'metal')
    m.turret(0, 0.75, 0.3, 0.1, 0.32)
    for y in (-0.2, 0.2, 0.55): m.engine(0, y, -1.25, 0.12, 0.08, 0.12)

def carrier_q(m):  # box kite: four parallel flight decks held in a square frame
    for x in (-0.3, 0.3):
        for y in (-0.3, 0.2):
            m.block(x - 0.2, x + 0.2, y - 0.05, y + 0.05, -1.1, 0.9, 'hull')
            m.block(x - 0.15, x + 0.15, y - 0.035, y + 0.035, 0.9, 0.92, 'void')
            m.block(x - 0.02, x + 0.02, y + 0.05, y + 0.06, -0.9, 0.7, 'accent')
    for z in (-1.0, -0.1, 0.8):                                                                         # the frame
        m.block(-0.52, 0.52, -0.36, -0.33, z - 0.04, z + 0.04, 'metal')
        m.block(-0.52, 0.52, 0.25, 0.28, z - 0.04, z + 0.04, 'metal')
        for sd in (-1, 1): xb(m, sd * 0.5, sd * 0.53, -0.36, 0.28, z - 0.04, z + 0.04, 'metal')
    m.block(-0.08, 0.08, -0.25, 0.15, -0.5, 0.2, 'hull', (0.8, 0.8))
    m.block(-0.06, 0.06, 0.1, 0.15, 0.2, 0.23, 'glass')
    for x, y in ((-0.3, -0.3), (0.3, -0.3), (-0.3, 0.2), (0.3, 0.2)): m.engine(x, y, -1.1, 0.08, 0.04, 0.1)

def carrier_r(m):  # ventral hangar: a slim command hull with a huge hangar pod hanging under it
    m.block(-0.2, 0.2, 0.05, 0.25, -1.3, 0.9)
    m.block(-0.2, 0.2, 0.05, 0.25, 0.9, 1.35, 'hull', (0.2, 0.5), (0, -0.03))
    m.block(-0.1, 0.1, 0.25, 0.4, -0.5, 0.0, 'hull', (0.8, 1))
    m.block(-0.08, 0.08, 0.32, 0.38, 0.0, 0.03, 'glass')
    for z in (-0.7, 0.4): m.block(-0.06, 0.06, -0.15, 0.05, z - 0.08, z + 0.08, 'metal')             # pylons
    m.block(-0.45, 0.45, -0.55, -0.15, -1.0, 0.75, 'hull', (0.9, 0.85))                                 # the hangar pod
    m.block(-0.38, 0.38, -0.5, -0.2, 0.75, 0.77, 'void')
    for sd in (-1, 1): xb(m, sd * 0.45, sd * 0.46, -0.45, -0.25, -0.9, 0.6, 'accent')
    m.turret(0, 0.25, 0.5, 0.08, 0.26)
    for x in (-0.25, 0, 0.25): m.engine(x, -0.35, -1.0, 0.09, 0.09, 0.1)
    m.engine(0, 0.15, -1.3, 0.09, 0.07, 0.1)

def carrier_s(m):  # fan: five flight decks spreading forward from a broad stern hub
    m.block(-0.55, 0.55, -0.2, 0.12, -1.3, -0.5, 'hull', (0.85, 1))
    m.block(-0.14, 0.14, 0.12, 0.34, -1.15, -0.75, 'hull', (0.8, 1))
    m.block(-0.11, 0.11, 0.26, 0.32, -0.75, -0.72, 'glass')
    for k in range(5):                                                                                 # the decks
        x, l = (k - 2) * 0.24, 1.1 - abs(k - 2) * 0.18
        m.block(x - 0.1, x + 0.1, -0.12, 0.04, -0.5, -0.5 + l, 'hull', (1, 1), ((k - 2) * 0.12, 0))
        m.block(x - 0.08, x + 0.08, -0.1, 0.02, -0.5 + l, -0.48 + l, 'void', (1, 1), ((k - 2) * 0.12, 0))
        m.block(x - 0.015, x + 0.015, 0.04, 0.05, -0.4, -0.6 + l, 'accent', (1, 1), ((k - 2) * 0.1, 0))
    for x in (-0.33, -0.11, 0.11, 0.33): m.engine(x, -0.04, -1.3, 0.08, 0.09, 0.1)

def carrier_t(m):  # arcology: a stepped city hull with glass domes, launch tubes between the blocks
    m.block(-0.5, 0.5, -0.2, 0.02, -1.25, 1.0)
    m.block(-0.5, 0.5, -0.2, 0.02, 1.0, 1.25, 'hull', (0.8, 0.6), (0, -0.03))
    for x, z, h in ((-0.3, -0.8, 0.25), (0.25, -0.6, 0.35), (-0.25, -0.1, 0.18), (0.3, 0.2, 0.22), (-0.2, 0.55, 0.3), (0.2, 0.75, 0.15)):
        m.block(x - 0.13, x + 0.13, 0.02, 0.02 + h, z - 0.15, z + 0.15, 'hull', (0.85, 1))             # city blocks
        m.block(x - 0.11, x + 0.11, 0.02 + h * 0.5, 0.02 + h * 0.5 + 0.03, z + 0.15, z + 0.152, 'glass')
    for x, z in ((0.0, -0.4), (0.05, 0.4)): m.egg(0.14, 0.1, z - 0.15, z + 0.15, 'glass', x=x, y=0.05, taper=0.6)  # domes
    for z in (-0.3, 0.1, 0.5): m.block(-0.04, 0.04, 0.02, 0.06, z - 0.06, z + 0.06, 'metal', over={3: 'void'})     # launch tubes
    for x in (-0.3, -0.1, 0.1, 0.3): m.engine(x, -0.09, -1.25, 0.08, 0.08, 0.1)

def carrier_u(m):  # twin towers: a flight deck with two tall towers at the stern, joined by a bridge
    m.block(-0.45, 0.45, -0.16, 0.05, -1.25, 1.0)
    m.block(-0.45, 0.45, -0.16, 0.05, 1.0, 1.25, 'hull', (0.85, 0.6), (0, -0.03))
    m.block(-0.38, 0.38, -0.12, 0.02, 1.1, 1.24, 'void')
    for z in (-0.4, 0.1, 0.6): m.block(-0.03, 0.03, 0.05, 0.065, z, z + 0.25, 'accent')
    for sd in (-1, 1):
        x = sd * 0.32
        m.block(x - 0.1, x + 0.1, 0.05, 0.6, -1.15, -0.75, 'hull', (0.85, 0.9))                         # towers
        for y in (0.2, 0.35, 0.5): xb(m, x - 0.1, x + 0.1, y, y + 0.03, -0.75, -0.73, 'glass')
    m.block(-0.24, 0.24, 0.45, 0.55, -1.0, -0.88, 'hull')                                               # bridge
    m.block(-0.2, 0.2, 0.48, 0.53, -0.88, -0.86, 'glass')
    m.turret(-0.32, 0.05, 0.4, 0.07, 0.22)
    m.turret(0.32, 0.05, 0.4, 0.07, 0.22)
    for x in (-0.3, -0.1, 0.1, 0.3): m.engine(x, -0.06, -1.25, 0.08, 0.08, 0.1)

# ---------------------------------------------------------------- variants 22-26: five more designs per ship type (v0.116)
# Small
def scout_v(m):    # dragonfly: a slim segmented body with two pairs of long glass wings
    m.block(-0.05, 0.05, -0.04, 0.05, -0.55, 0.3)
    m.egg(0.08, 0.07, 0.25, 0.55, 'hull', taper=0.4)
    for sd in (-1, 1): m.block(sd * 0.05 - 0.035, sd * 0.05 + 0.035, 0.0, 0.07, 0.42, 0.5, 'glass')  # compound eyes
    for z in (-0.4, -0.25, -0.1): m.block(-0.055, 0.055, 0.04, 0.06, z, z + 0.05, 'accent')
    for sd in (-1, 1):
        m.plate(sd, 0.05, 0.1, 0.22, 0.45, 0.02, 0.12, 0.05, 0.01, 'glass', 0.08)
        m.plate(sd, 0.05, -0.08, 0.04, 0.4, -0.2, -0.1, 0.04, 0.01, 'glass', 0.06)
    m.engine(0, 0, -0.55, 0.05, 0.04, 0.08)

def scout_w(m):    # hourglass: two rounded halves joined by a thin waist ringed with sensors
    m.egg(0.16, 0.12, 0.05, 0.55, 'hull', taper=0.35, mid=0.4)
    m.egg(0.15, 0.11, -0.5, -0.02, 'hull', taper=0.5, mid=0.6)
    m.block(-0.04, 0.04, -0.04, 0.04, -0.05, 0.08, 'metal')
    m.ring(0.02, 0.1, 0.022, 8, 'glass', 0.02)
    m.block(-0.06, 0.06, 0.1, 0.14, 0.25, 0.4, 'glass', (0.7, 1))
    m.spike(0, 0, 0.52, 0.015, 0.2, 'metal')
    for sd in (-1, 1): m.engine(sd * 0.07, 0, -0.5, 0.05, 0.05, 0.08)

def scout_x(m):    # sickle: a curved blade hull that hooks to one side, an engine at its heel
    segs = [(-0.5, -0.25, 0.0), (-0.25, 0.0, 0.02), (0.0, 0.2, 0.06), (0.2, 0.38, 0.12), (0.38, 0.52, 0.2)]
    for z0, z1, x in segs: m.block(x - 0.07, x + 0.07, -0.03, 0.04, z0, z1, 'hull', (0.95, 0.9))
    m.block(0.13, 0.27, -0.03, 0.04, 0.52, 0.62, 'hull', (0.1, 0.4), (0.06, 0))
    m.plate(-1, 0.06, -0.4, 0.3, 0.25, -0.35, -0.05, 0.0, 0.012)                                     # the inner edge
    m.block(-0.04, 0.04, 0.04, 0.09, -0.25, 0.05, 'glass', (0.7, 0.6))
    for z0, z1, x in segs[1:]: m.block(x + 0.065, x + 0.075, -0.02, 0.03, z0, z1, 'accent')
    m.engine(0, 0, -0.5, 0.06, 0.05, 0.1)

def scout_y(m):    # lattice: a triangular frame of struts around a glowing sensor core
    m.egg(0.08, 0.08, -0.1, 0.18, 'glow', taper=0.5)
    pts = [(0.0, 0.2), (-0.2, -0.12), (0.2, -0.12)]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]):
        for z in (-0.35, 0.35):
            xb(m, x0, x1, min(y0, y1) - 0.012, max(y0, y1) + 0.012, z - 0.012, z + 0.012, 'metal') if abs(y0 - y1) < 0.01 else None
    for x, y in pts:
        m.block(x - 0.02, x + 0.02, y - 0.02, y + 0.02, -0.4, 0.4, 'metal')                         # long struts
        m.block(x - 0.035, x + 0.035, y - 0.035, y + 0.035, 0.32, 0.4, 'accent')
        m.spike(x, y, 0.4, 0.02, 0.18, 'metal')
    for z in (-0.35, 0.35):
        m.block(-0.2, 0.2, -0.13, -0.11, z - 0.015, z + 0.015, 'metal')
        for sd in (-1, 1): m.block(sd * 0.1 - 0.015, sd * 0.1 + 0.015, -0.12, 0.2, z - 0.015, z + 0.015, 'metal', (1, 1), (-sd * 0.1, 0))
    m.engine(0, 0.2, -0.4, 0.04, 0.04, 0.08)
    for sd in (-1, 1): m.engine(sd * 0.2, -0.12, -0.4, 0.04, 0.04, 0.08)

def scout_z(m):    # jellyfish: a glass dome over a short body, trailing a fringe of antenna tendrils
    m.egg(0.22, 0.17, -0.15, 0.35, 'glass', y=0.08, taper=0.5)
    m.ring(0.1, 0.2, 0.03, 10, 'hull', 0.2, y=-0.02)                                                 # the rim
    m.egg(0.07, 0.05, 0.02, 0.18, 'glow', y=0.2, taper=0.5)
    for k in range(6):
        a = 2 * math.pi * k / 6
        x = 0.17 * math.cos(a)
        m.block(x - 0.012, x + 0.012, -0.05, -0.03, -0.55 + 0.04 * (k % 2), -0.1, 'accent', (1, 1), (0, 0.02))
    m.engine(0, -0.04, -0.15, 0.06, 0.04, 0.08)

def fighter_v(m):  # swallowtail: a sharp nose, swept wings and a deeply forked tail
    m.block(-0.12, 0.12, -0.05, 0.06, -0.3, 0.2)
    m.block(-0.12, 0.12, -0.05, 0.06, 0.2, 0.7, 'hull', (0.1, 0.3), (0, -0.01))
    m.block(-0.07, 0.07, 0.06, 0.13, -0.1, 0.25, 'glass', (0.6, 0.4), (0, -0.02))
    for sd in (-1, 1):
        m.plate(sd, 0.11, -0.1, 0.2, 0.5, -0.25, -0.12, 0.0, 0.016)
        m.plate(sd, 0.06, -0.3, -0.1, 0.3, -0.75, -0.65, 0.0, 0.016, 'accent')                     # tail forks
        m.gunpod(sd * 0.42, -0.02, -0.2, 0.05, 0.035, 0.22, twin=False)
        m.engine(sd * 0.07, 0, -0.3, 0.06, 0.05, 0.12)

def fighter_w(m):  # kestrel: anhedral gull wings with an engine pod at each elbow
    m.block(-0.1, 0.1, -0.05, 0.07, -0.45, 0.25)
    m.block(-0.1, 0.1, -0.05, 0.07, 0.25, 0.6, 'hull', (0.3, 0.4), (0, -0.02))
    m.block(-0.065, 0.065, 0.07, 0.14, -0.05, 0.3, 'glass', (0.6, 0.4), (0, -0.02))
    for sd in (-1, 1):
        m.plate(sd, 0.09, -0.3, 0.05, 0.3, -0.25, -0.02, 0.02, 0.016, ty=0.12)                      # rising inner wing
        m.plate(sd, 0.3, -0.25, -0.02, 0.6, -0.35, -0.2, 0.12, 0.016, ty=-0.08)                    # drooping outer wing
        m.engine(sd * 0.3, 0.1, -0.05, 0.06, 0.06, 0.32)
        m.block(sd * 0.6 - 0.02, sd * 0.6 + 0.02, -0.1, -0.06, -0.4, -0.15, 'accent')
        m.block(sd * 0.3 - 0.012, sd * 0.3 + 0.012, 0.09, 0.11, 0.0, 0.3, 'metal')
    m.fin(0, 0.07, 0.22, -0.45, -0.2)

def fighter_x(m):  # needle trio: three long needles side by side, braced by one crossbar near the stern
    for x, l in ((-0.22, 0.45), (0.0, 0.65), (0.22, 0.45)):
        m.block(x - 0.05, x + 0.05, -0.05, 0.05, -0.5, l - 0.2)
        m.block(x - 0.05, x + 0.05, -0.05, 0.05, l - 0.2, l, 'hull', (0.1, 0.1))
        m.engine(x, 0, -0.5, 0.045, 0.045, 0.1)
    m.block(-0.3, 0.3, -0.03, 0.04, -0.35, -0.2, 'metal')
    m.block(-0.3, 0.3, 0.04, 0.06, -0.33, -0.22, 'accent')
    m.block(-0.04, 0.04, 0.05, 0.11, -0.05, 0.25, 'glass', (0.6, 0.4))
    for x in (-0.22, 0.22): m.block(x - 0.012, x + 0.012, -0.012, 0.012, 0.25, 0.42, 'metal')

def fighter_y(m):  # leaf: one broad leaf-shaped wing, a raised vein down the middle and a cockpit bud
    m.block(-0.3, 0.3, -0.03, 0.02, -0.2, 0.15, 'hull', (0.6, 1))
    m.block(-0.3, 0.3, -0.03, 0.02, 0.15, 0.6, 'hull', (0.05, 1))
    m.block(-0.3, 0.3, -0.03, 0.02, -0.2, -0.55, 'hull', (0.15, 1))
    m.block(-0.025, 0.025, 0.02, 0.05, -0.55, 0.55, 'accent')
    for z in (-0.1, 0.1, 0.3):
        for sd in (-1, 1): m.plate(sd, 0.02, z - 0.02, z + 0.02, 0.22 - z * 0.3, z - 0.12, z - 0.09, 0.025, 0.008, 'accent')
    m.egg(0.07, 0.06, -0.05, 0.25, 'glass', y=0.05, taper=0.5)
    for sd in (-1, 1): m.engine(sd * 0.1, -0.02, -0.45, 0.05, 0.04, 0.1)

def fighter_z(m):  # pincer: a cockpit pod between two forward-curving claws that carry the guns
    m.egg(0.14, 0.11, -0.4, 0.3, 'hull', taper=0.5)
    m.block(-0.07, 0.07, 0.07, 0.14, 0.0, 0.25, 'glass', (0.6, 0.5))
    for sd in (-1, 1):
        x = sd * 0.25
        xb(m, sd * 0.1, sd * 0.32, -0.04, 0.03, -0.2, -0.05, 'metal')
        m.block(x - 0.05, x + 0.05, -0.05, 0.04, -0.15, 0.25, 'hull', (0.9, 0.9), (sd * 0.06, 0))
        m.block(x - 0.05, x + 0.05, -0.05, 0.04, 0.25, 0.55, 'hull', (0.2, 0.4), (-sd * 0.12, 0))
        m.block(x + sd * 0.05 - 0.01, x + sd * 0.05 + 0.01, -0.03, 0.02, -0.1, 0.25, 'accent')
        m.gunpod(x, -0.07, 0.0, 0.15, 0.03, 0.2, twin=False)
    m.engine(0, 0, -0.4, 0.08, 0.06, 0.1)

def heavy_v(m):    # ox: a wide blunt body with two horn cannons curving forward and out
    m.block(-0.26, 0.26, -0.1, 0.1, -0.55, 0.3)
    m.block(-0.26, 0.26, -0.1, 0.1, 0.3, 0.5, 'hull', (0.8, 0.7))
    m.block(-0.12, 0.12, 0.1, 0.2, -0.3, 0.2, 'hull', (0.8, 0.8))
    m.block(-0.08, 0.08, 0.12, 0.18, 0.2, 0.24, 'glass')
    m.block(-0.27, 0.27, 0.06, 0.1, -0.4, -0.28, 'accent')
    for sd in (-1, 1):
        m.block(sd * 0.27 - 0.06, sd * 0.27 + 0.06, -0.04, 0.08, 0.1, 0.4, 'metal', (0.8, 0.8), (sd * 0.1, 0.02))
        m.block(sd * 0.37 - 0.048, sd * 0.37 + 0.048, -0.02, 0.07, 0.4, 0.7, 'metal', (0.2, 0.3), (-sd * 0.06, 0.04))
        m.engine(sd * 0.14, 0, -0.55, 0.09, 0.08, 0.14)

def heavy_w(m):    # lamprey: a round armoured body, a void mouth ringed with teeth up front
    m.egg(0.22, 0.2, -0.6, 0.5, 'hull', taper=0.7, mid=0.6)
    m.block(-0.13, 0.13, -0.12, 0.12, 0.48, 0.52, 'void')
    m.ring(0.5, 0.17, 0.03, 10, 'metal', 0.06)
    for k in range(6):
        a = 2 * math.pi * k / 6 + 0.3
        m.spike(0.15 * math.cos(a), 0.15 * math.sin(a), 0.5, 0.025, 0.15, 'metal', -0.04 * math.sin(a), -0.04 * math.cos(a))
    for z in (-0.3, -0.05, 0.2): m.ring(z, 0.215, 0.025, 8, 'accent', 0.03)
    m.block(-0.06, 0.06, 0.17, 0.24, -0.25, 0.1, 'glass', (0.7, 0.8))
    for sd in (-1, 1): m.plate(sd, 0.18, -0.55, -0.35, 0.38, -0.65, -0.55, 0.0, 0.02, 'accent')
    m.engine(0, 0, -0.6, 0.1, 0.09, 0.14)

def heavy_x(m):    # stacked barge: two flat hulls one above the other, a tall tail tying them together
    for y in (-0.12, 0.1):
        m.block(-0.22, 0.22, y - 0.05, y + 0.05, -0.5, 0.35)
        m.block(-0.22, 0.22, y - 0.05, y + 0.05, 0.35, 0.55, 'hull', (0.5, 0.6))
        for sd in (-1, 1): m.engine(sd * 0.13, y, -0.5, 0.06, 0.04, 0.12)
    m.fin(0, -0.07, 0.35, -0.5, -0.15, 0.025)
    for sd in (-1, 1): m.block(sd * 0.2 - 0.025, sd * 0.2 + 0.025, -0.07, 0.05, -0.2, 0.2, 'metal')
    m.block(-0.1, 0.1, 0.15, 0.2, 0.1, 0.4, 'glass', (0.7, 1))
    m.gunpod(0, -0.2, 0.0, 0.4, 0.05, 0.25)
    m.block(-0.23, 0.23, 0.13, 0.16, -0.3, -0.15, 'accent')

def heavy_y(m):    # chevrons: three nested chevron wings stacked along a short spine
    m.block(-0.08, 0.08, -0.06, 0.08, -0.55, 0.55)
    m.block(-0.08, 0.08, -0.06, 0.08, 0.55, 0.68, 'hull', (0.2, 0.3))
    for i, z in enumerate((0.3, -0.05, -0.4)):
        w = 0.28 + i * 0.12
        m.plate(-1, 0.07, z - 0.1, z + 0.08, w, z - 0.3, z - 0.18, 0.0, 0.02, 'accent' if i == 1 else 'hull')
        m.plate(1, 0.07, z - 0.1, z + 0.08, w, z - 0.3, z - 0.18, 0.0, 0.02, 'accent' if i == 1 else 'hull')
    m.block(-0.05, 0.05, 0.08, 0.15, 0.1, 0.4, 'glass', (0.6, 0.5))
    for sd in (-1, 1):
        m.gunpod(sd * 0.36, -0.03, -0.35, -0.1, 0.04, 0.2, twin=False)
        m.engine(sd * 0.05, 0, -0.55, 0.05, 0.05, 0.12)

def heavy_z(m):    # rail rider: a small body hung under one huge railgun that runs past both ends
    m.block(-0.16, 0.16, -0.15, 0.0, -0.4, 0.3)
    m.block(-0.16, 0.16, -0.15, 0.0, 0.3, 0.45, 'hull', (0.6, 0.6))
    m.block(-0.08, 0.08, -0.12, -0.04, 0.35, 0.43, 'glass')
    m.block(-0.06, 0.06, 0.0, 0.08, -0.3, 0.2, 'metal')                                            # pylon
    m.block(-0.07, 0.07, 0.08, 0.18, -0.65, 0.8, 'metal')                                          # the rail
    m.block(-0.03, 0.03, 0.18, 0.2, -0.6, 0.78, 'glow')
    for z in (-0.4, -0.1, 0.2, 0.5): m.ring(z, 0.09, 0.02, 6, 'accent', 0.02, y=0.13)
    for sd in (-1, 1):
        m.plate(sd, 0.15, -0.4, -0.1, 0.4, -0.5, -0.35, -0.08, 0.018)
        m.engine(sd * 0.09, -0.08, -0.4, 0.06, 0.06, 0.12)

# Medium
def corvette_v(m): # lancehead: a diamond warhead of a bow on a thin neck, a broad engine section
    m.block(-0.22, 0.22, -0.1, 0.08, -0.8, -0.2)
    m.block(-0.07, 0.07, -0.05, 0.05, -0.2, 0.3, 'metal')                                          # the neck
    m.block(-0.25, 0.25, -0.1, 0.1, 0.3, 0.55, 'hull', (1, 1))
    m.block(-0.25, 0.25, -0.1, 0.1, 0.3, 0.2, 'hull', (0.3, 0.4))
    m.block(-0.25, 0.25, -0.1, 0.1, 0.55, 0.95, 'hull', (0.05, 0.1))
    m.block(-0.26, 0.26, -0.02, 0.02, 0.4, 0.5, 'accent')
    m.block(-0.1, 0.1, 0.08, 0.16, -0.6, -0.35, 'hull', (0.8, 1))
    m.block(-0.08, 0.08, 0.11, 0.15, -0.35, -0.33, 'glass')
    m.turret(0, 0.1, 0.42, 0.07, 0.2)
    for sd in (-1, 1):
        m.plate(sd, 0.2, -0.75, -0.4, 0.45, -0.85, -0.7, 0.0, 0.02)
        m.engine(sd * 0.12, 0, -0.8, 0.08, 0.07, 0.15)

def corvette_w(m): # sail runner: a slim hull with one great asymmetric sail on its flank
    m.block(-0.15, 0.15, -0.08, 0.07, -0.75, 0.4)
    m.block(-0.15, 0.15, -0.08, 0.07, 0.4, 0.85, 'hull', (0.2, 0.4))
    m.block(-0.08, 0.08, 0.07, 0.14, -0.2, 0.2, 'glass', (0.7, 0.6))
    xb(m, 0.15, 0.25, -0.02, 0.02, -0.5, 0.2, 'metal')
    m.plate(1, 0.25, -0.6, 0.3, 0.6, -0.75, -0.3, 0.0, 0.012, 'accent', 0.25)                       # the sail
    m.block(0.58, 0.62, 0.2, 0.3, -0.78, -0.3, 'metal')
    m.plate(-1, 0.14, -0.7, -0.4, 0.3, -0.8, -0.65, 0.0, 0.02)
    m.turret(0, 0.07, 0.45, 0.07, 0.22)
    m.engine(0, 0, -0.75, 0.1, 0.07, 0.15)

def corvette_x(m): # tri-drive: a long needle nose ahead of three heavy engine nacelles in a triangle
    m.block(-0.12, 0.12, -0.08, 0.08, -0.45, 0.3)
    m.block(-0.12, 0.12, -0.08, 0.08, 0.3, 0.95, 'hull', (0.08, 0.1))
    m.block(-0.07, 0.07, 0.08, 0.15, -0.1, 0.25, 'glass', (0.6, 0.5))
    for x, y in ((0.0, 0.2), (-0.2, -0.12), (0.2, -0.12)):
        xb(m, 0, x, min(0, y) - 0.02, max(0, y) + 0.02, -0.4, -0.25, 'metal')
        m.block(x - 0.08, x + 0.08, y - 0.08, y + 0.08, -0.85, -0.3, 'hull', (0.8, 0.8))
        m.block(x - 0.085, x + 0.085, y - 0.02, y + 0.02, -0.7, -0.6, 'accent')
        m.engine(x, y, -0.85, 0.07, 0.07, 0.08)
    for sd in (-1, 1): m.gunpod(sd * 0.13, -0.05, 0.0, 0.3, 0.035, 0.2, twin=False)

def corvette_y(m): # keel blade: a narrow hull over a deep keel, a dorsal crest of sensor spines
    m.block(-0.12, 0.12, -0.05, 0.1, -0.8, 0.45)
    m.block(-0.12, 0.12, -0.05, 0.1, 0.45, 0.85, 'hull', (0.15, 0.4))
    m.block(-0.03, 0.03, -0.4, -0.05, -0.7, 0.5, 'hull', (1, 0.4), (0, 0.1))                       # the keel
    m.block(-0.035, 0.035, -0.3, -0.27, -0.6, 0.3, 'accent')
    m.block(-0.07, 0.07, 0.1, 0.17, -0.35, -0.05, 'hull', (0.8, 1))
    m.block(-0.06, 0.06, 0.13, 0.16, -0.05, -0.03, 'glass')
    for z in (-0.6, -0.45, -0.3, 0.05, 0.2): m.spike(0, 0.1, z, 0.015, 0.12, 'metal', 0.12)
    m.turret(0, 0.1, 0.3, 0.06, 0.2)
    for sd in (-1, 1): m.engine(sd * 0.07, 0.02, -0.8, 0.06, 0.06, 0.14)

def corvette_z(m): # arc pincer: two forward arms with a glowing arc emitter strung between their tips
    m.block(-0.18, 0.18, -0.08, 0.08, -0.8, 0.1)
    m.block(-0.1, 0.1, 0.08, 0.16, -0.5, -0.1, 'hull', (0.8, 1))
    m.block(-0.08, 0.08, 0.1, 0.15, -0.1, -0.08, 'glass')
    for sd in (-1, 1):
        x = sd * 0.25
        xb(m, sd * 0.15, sd * 0.32, -0.05, 0.05, -0.1, 0.1, 'metal')
        m.block(x - 0.06, x + 0.06, -0.06, 0.06, 0.1, 0.75, 'hull', (0.5, 0.6), (-sd * 0.08, 0))
        m.block(x - 0.065, x + 0.065, -0.01, 0.01, 0.15, 0.5, 'accent', (0.7, 1), (-sd * 0.04, 0))
        m.egg(0.04, 0.04, 0.72, 0.82, 'glow', x=x - sd * 0.08)
        m.engine(sd * 0.1, 0, -0.8, 0.07, 0.06, 0.14)
    m.block(-0.15, 0.15, -0.01, 0.01, 0.76, 0.78, 'glow')

def frigate_v(m):  # terraced wedge: a wedge hull climbing in steps to a bridge at the stern
    m.block(-0.32, 0.32, -0.12, 0.05, -0.95, 0.4)
    m.block(-0.32, 0.32, -0.12, 0.05, 0.4, 0.95, 'hull', (0.1, 0.4))
    for i, (z0, z1) in enumerate(((-0.9, 0.2), (-0.85, -0.15), (-0.8, -0.45))):
        w = 0.25 - i * 0.06
        m.block(-w, w, 0.05 + i * 0.09, 0.14 + i * 0.09, z0, z1, 'hull', (0.95, 1))
        m.block(-w - 0.005, w + 0.005, 0.11 + i * 0.09, 0.13 + i * 0.09, z1 - 0.06, z1, 'accent')
    m.block(-0.08, 0.08, 0.32, 0.36, -0.45, -0.43, 'glass')
    m.turret(0, 0.05, 0.45, 0.09, 0.3)
    for sd in (-1, 1): m.turret(sd * 0.17, 0.14, -0.05, 0.06, 0.2)
    for x in (-0.2, 0, 0.2): m.engine(x, -0.03, -0.95, 0.07, 0.07, 0.12)

def frigate_w(m):  # ladder: two parallel spines joined by rungs, modules hung between them
    for sd in (-1, 1):
        x = sd * 0.22
        m.block(x - 0.05, x + 0.05, -0.05, 0.05, -0.95, 0.75)
        m.block(x - 0.05, x + 0.05, -0.05, 0.05, 0.75, 0.95, 'hull', (0.3, 0.4))
        m.engine(x, 0, -0.95, 0.06, 0.05, 0.12)
        m.block(x - 0.055, x + 0.055, 0.03, 0.06, -0.8, 0.6, 'accent', (1, 1))
    for z in (-0.75, -0.4, -0.05, 0.3, 0.6): m.block(-0.18, 0.18, -0.02, 0.02, z - 0.02, z + 0.02, 'metal')
    for z, mat in ((-0.6, 'hull'), (-0.22, 'metal'), (0.12, 'hull')):
        m.block(-0.14, 0.14, -0.13, 0.08, z - 0.13, z + 0.13, mat)
    m.block(-0.1, 0.1, 0.05, 0.14, 0.35, 0.65, 'hull', (0.8, 1))
    m.block(-0.08, 0.08, 0.08, 0.12, 0.65, 0.67, 'glass')
    m.turret(0, 0.08, -0.22, 0.08, 0.25)

def frigate_x(m):  # cathedral prow: a tall pointed bow with a lit window, flying buttresses along the flanks
    m.block(-0.24, 0.24, -0.12, 0.12, -0.95, 0.35)
    m.block(-0.24, 0.24, -0.12, 0.12, 0.35, 0.95, 'hull', (0.15, 0.8), (0, 0.06))
    m.block(-0.08, 0.08, 0.12, 0.45, 0.1, 0.4, 'hull', (0.1, 0.5), (0, -0.08))                     # the gable
    m.block(-0.05, 0.05, 0.14, 0.3, 0.38, 0.4, 'glass')
    for z in (-0.65, -0.3, 0.05):
        for sd in (-1, 1):
            m.block(sd * 0.27 - 0.03, sd * 0.27 + 0.03, -0.1, 0.25, z - 0.04, z + 0.04, 'metal', (1, 0.3), (0, 0.04))
            m.spike(sd * 0.27, 0.27, z, 0.02, 0.1, 'accent', 0.12)
    m.block(-0.12, 0.12, 0.12, 0.3, -0.8, -0.4, 'hull', (0.85, 1))
    m.block(-0.03, 0.03, 0.3, 0.55, -0.65, -0.55, 'metal', (0.3, 1))
    m.turret(0, 0.12, -0.15, 0.08, 0.24)
    for x in (-0.15, 0.15): m.engine(x, 0, -0.95, 0.08, 0.08, 0.14)

def frigate_y(m):  # drum: a long hull through a great rotating drum, spokes visible at its face
    m.block(-0.14, 0.14, -0.1, 0.1, -0.95, 0.6)
    m.block(-0.14, 0.14, -0.1, 0.1, 0.6, 0.95, 'hull', (0.3, 0.4))
    m.ring(-0.25, 0.3, 0.09, 14, 'hull', 0.22)
    m.ring(-0.25, 0.3, 0.095, 14, 'accent', 0.04)
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        c, s = math.cos(a), math.sin(a)
        xb(m, 0, 0.25 * c, min(0, 0.25 * s) - 0.015, max(0, 0.25 * s) + 0.015, -0.04, -0.01, 'metal')
    m.block(-0.08, 0.08, 0.1, 0.17, 0.2, 0.5, 'glass', (0.7, 1))
    m.turret(0, 0.1, 0.62, 0.07, 0.22)
    for x in (-0.08, 0.08): m.engine(x, 0, -0.95, 0.06, 0.07, 0.12)

def frigate_z(m):  # skeleton: an open frame of girders around a glowing core, a few armour plates hung on it
    m.egg(0.13, 0.13, -0.4, 0.15, 'glow', taper=0.5)
    for x, y in ((-0.22, -0.12), (0.22, -0.12), (-0.22, 0.14), (0.22, 0.14)):
        m.block(x - 0.022, x + 0.022, y - 0.022, y + 0.022, -0.9, 0.7, 'metal')
    for z in (-0.85, -0.5, -0.1, 0.25, 0.65):
        for y in (-0.12, 0.14): m.block(-0.22, 0.22, y - 0.018, y + 0.018, z - 0.018, z + 0.018, 'metal')
        for x in (-0.22, 0.22): m.block(x - 0.018, x + 0.018, -0.12, 0.14, z - 0.018, z + 0.018, 'metal')
    m.block(-0.25, 0.25, 0.16, 0.2, 0.25, 0.65, 'hull')                                           # plates
    m.block(0.24, 0.28, -0.1, 0.12, -0.5, -0.1, 'hull')
    m.block(-0.18, 0.18, -0.12, 0.14, 0.65, 0.95, 'hull', (0.3, 0.5))
    m.block(-0.08, 0.08, 0.05, 0.1, 0.94, 0.96, 'glass')
    m.turret(0, 0.2, 0.45, 0.07, 0.22)
    for x in (-0.12, 0.12): m.engine(x, 0, -0.9, 0.07, 0.07, 0.1)

def gunboat_v(m):  # mortar nest: six stubby wide barrels raised forward on a squat armoured base
    m.block(-0.34, 0.34, -0.14, 0.06, -0.7, 0.5)
    m.block(-0.34, 0.34, -0.14, 0.06, 0.5, 0.7, 'hull', (0.8, 0.6))
    m.block(-0.36, 0.36, 0.02, 0.06, -0.6, 0.45, 'accent', (0.95, 1))
    for i, (x, z) in enumerate(((-0.2, 0.25), (0, 0.25), (0.2, 0.25), (-0.2, -0.05), (0, -0.05), (0.2, -0.05))):
        m.block(x - 0.07, x + 0.07, 0.06, 0.12, z - 0.08, z + 0.08, 'metal')
        m.block(x - 0.055, x + 0.055, 0.1, 0.18, z, z + 0.22, 'metal', (1, 1), (0, 0.12), over={1: 'void'})
    m.block(-0.12, 0.12, 0.06, 0.2, -0.6, -0.3, 'hull', (0.85, 1))
    m.block(-0.09, 0.09, 0.15, 0.19, -0.3, -0.28, 'glass')
    for sd in (-1, 1): m.engine(sd * 0.2, -0.04, -0.7, 0.09, 0.08, 0.14)

def gunboat_w(m):  # battering ram: a vast armoured wedge ram up front, a short gun deck behind it
    m.block(-0.3, 0.3, -0.12, 0.08, -0.75, 0.05)
    m.block(-0.4, 0.4, -0.16, 0.12, 0.05, 0.4, 'hull', (1, 1))
    m.block(-0.4, 0.4, -0.16, 0.12, 0.4, 0.85, 'hull', (0.05, 0.3), (0, -0.02))
    m.block(-0.41, 0.41, 0.1, 0.13, 0.05, 0.25, 'accent')
    m.block(-0.42, 0.42, -0.03, 0.01, 0.1, 0.4, 'metal')
    for z in (-0.5, -0.2): m.turret(0, 0.08, z, 0.09, 0.26)
    for sd in (-1, 1):
        m.turret(sd * 0.22, 0.08, -0.35, 0.06, 0.18)
        m.engine(sd * 0.15, -0.02, -0.75, 0.09, 0.08, 0.14)

def gunboat_x(m):  # twin towers: two tall armoured gun towers on a low hull, a bridge slung between them
    m.block(-0.34, 0.34, -0.14, 0.04, -0.75, 0.55)
    m.block(-0.34, 0.34, -0.14, 0.04, 0.55, 0.75, 'hull', (0.7, 0.6))
    for sd in (-1, 1):
        x = sd * 0.2
        m.block(x - 0.11, x + 0.11, 0.04, 0.4, -0.2, 0.15, 'hull', (0.85, 0.9))
        m.block(x - 0.115, x + 0.115, 0.3, 0.33, -0.2, 0.15, 'accent')
        m.turret(x, 0.4, 0.0, 0.08, 0.26)
        m.turret(x, 0.04, 0.45, 0.07, 0.2)
        m.engine(x, -0.04, -0.75, 0.09, 0.08, 0.14)
    m.block(-0.1, 0.1, 0.26, 0.32, -0.1, 0.05, 'hull')
    m.block(-0.08, 0.08, 0.27, 0.31, 0.05, 0.07, 'glass')

def gunboat_y(m):  # space tank: a hull with armoured side skirts and one huge turret with a long barrel
    m.block(-0.28, 0.28, -0.14, 0.05, -0.7, 0.55)
    m.block(-0.28, 0.28, -0.14, 0.05, 0.55, 0.72, 'hull', (0.8, 0.5))
    for sd in (-1, 1):
        x = sd * 0.34
        m.block(x - 0.07, x + 0.07, -0.18, 0.02, -0.72, 0.65, 'metal')
        for z in (-0.55, -0.3, -0.05, 0.2, 0.45): m.block(x - 0.075, x + 0.075, -0.15, -0.05, z - 0.06, z + 0.06, 'accent')
        m.engine(sd * 0.15, -0.04, -0.7, 0.08, 0.08, 0.12)
    m.block(-0.2, 0.2, 0.05, 0.12, -0.35, 0.15, 'metal')
    m.block(-0.18, 0.18, 0.12, 0.26, -0.3, 0.15, 'hull', (0.8, 0.7), (0, -0.02))
    m.block(-0.04, 0.04, 0.16, 0.22, 0.15, 0.85, 'metal')
    m.block(-0.055, 0.055, 0.145, 0.235, 0.75, 0.85, 'metal')
    m.block(-0.06, 0.06, 0.2, 0.24, -0.05, 0.08, 'glass')

def gunboat_z(m):  # mace: a squat armoured ball studded with spikes, a cluster of rams up front
    m.egg(0.36, 0.26, -0.6, 0.45, 'hull', taper=0.65, mid=0.55)
    m.ring(-0.05, 0.36, 0.035, 12, 'accent', 0.05)
    for k in range(8):
        a = 2 * math.pi * k / 8
        m.spike(0.3 * math.cos(a), 0.2 * math.sin(a), -0.05, 0.04, 0.22, 'metal', 0.12 * math.sin(a), 0.14 * math.cos(a))
    for x, y in ((0, 0.08), (-0.12, -0.05), (0.12, -0.05)): m.spike(x, y, 0.4, 0.05, 0.35, 'metal')
    m.turret(0, 0.24, -0.15, 0.08, 0.24)
    for sd in (-1, 1): m.turret(sd * 0.2, 0.17, 0.15, 0.06, 0.18)
    for sd in (-1, 1): m.engine(sd * 0.12, -0.02, -0.6, 0.09, 0.08, 0.14)

# Large
def destroyer_v(m):  # arrow: a long thin shaft, a broad arrowhead bow and fletching fins at the stern
    m.block(-0.1, 0.1, -0.08, 0.08, -1.4, 0.6)
    m.block(-0.36, 0.36, -0.1, 0.1, 0.6, 0.85, 'hull', (1, 1))
    m.block(-0.36, 0.36, -0.1, 0.1, 0.85, 1.4, 'hull', (0.04, 0.2))
    m.block(-0.36, 0.36, -0.1, 0.1, 0.6, 0.45, 'hull', (0.3, 0.6))
    m.block(-0.37, 0.37, -0.01, 0.01, 0.62, 0.9, 'accent', (0.4, 1))
    m.turret(0, 0.1, 0.8, 0.1, 0.34)
    for sd in (-1, 1):
        m.plate(sd, 0.09, -1.35, -0.85, 0.4, -1.45, -1.1, 0.0, 0.02, 'accent')
        m.fin(sd * 0.06, 0.08, 0.35, -1.35, -0.9, sweep=0.5)
    m.block(-0.08, 0.08, 0.08, 0.2, -0.3, 0.2, 'hull', (0.8, 1))
    m.block(-0.06, 0.06, 0.15, 0.19, 0.2, 0.22, 'glass')
    for z in (-0.7, -0.1): m.turret(0, 0.08, z, 0.08, 0.24)
    m.engine(0, 0, -1.4, 0.09, 0.08, 0.14)

def destroyer_w(m):  # double blade: two long blades stacked over and under, a command block between them
    for y, f in ((0.12, 1), (-0.18, -1)):
        m.block(-0.26, 0.26, y - 0.04, y + 0.04, -1.3, 0.6)
        m.block(-0.26, 0.26, y - 0.04, y + 0.04, 0.6, 1.3 - (0.15 if f < 0 else 0), 'hull', (0.05, 0.6))
        m.block(-0.265, 0.265, y + 0.035 * f, y + 0.045 * f if f > 0 else y - 0.035, -1.1, 0.4, 'accent') if f > 0 else None
    m.block(-0.14, 0.14, -0.14, 0.08, -1.2, 0.2, 'metal')
    m.block(-0.1, 0.1, 0.16, 0.28, -0.6, -0.2, 'hull', (0.85, 1))
    m.block(-0.08, 0.08, 0.2, 0.26, -0.2, -0.18, 'glass')
    m.turret(0, 0.16, 0.3, 0.09, 0.3)
    for sd in (-1, 1): m.gunpod(sd * 0.2, -0.03, 0.2, 0.5, 0.05, 0.3)
    for x in (-0.15, 0, 0.15): m.engine(x, -0.03, -1.3, 0.07, 0.07, 0.12)

def destroyer_x(m):  # barbed: a lean hull lined with barbs that sweep back, like a harpoon tip
    m.block(-0.22, 0.22, -0.12, 0.08, -1.35, 0.6)
    m.block(-0.22, 0.22, -0.12, 0.08, 0.6, 1.4, 'hull', (0.08, 0.3), (0, -0.03))
    for z in (-0.9, -0.45, 0.0, 0.45, 0.9):
        for sd in (-1, 1):
            m.block(sd * 0.2 - 0.03, sd * 0.2 + 0.03, -0.06, 0.02, z, z + 0.25, 'metal', (1, 1), (sd * 0.0, 0)) 
            m.spike(sd * 0.22, -0.02, z + 0.2, 0.03, -0.3, 'metal', 0, sd * 0.18)
    m.block(-0.1, 0.1, 0.08, 0.24, -0.55, -0.1, 'hull', (0.85, 1))
    m.block(-0.08, 0.08, 0.17, 0.22, -0.1, -0.08, 'glass')
    m.block(-0.225, 0.225, 0.06, 0.09, -1.2, 0.5, 'accent', (0.9, 1))
    for z in (0.35, 0.8): m.turret(0, 0.08, z, 0.09, 0.3)
    for x in (-0.12, 0.12): m.engine(x, -0.02, -1.35, 0.09, 0.09, 0.14)

def destroyer_y(m):  # catamaran: two long slim hulls with a raised command pod slung between them
    for sd in (-1, 1):
        x = sd * 0.3
        m.block(x - 0.1, x + 0.1, -0.1, 0.06, -1.35, 0.7)
        m.block(x - 0.1, x + 0.1, -0.1, 0.06, 0.7, 1.3, 'hull', (0.2, 0.4))
        m.block(x - 0.105, x + 0.105, 0.03, 0.065, -1.1, 0.5, 'accent')
        m.turret(x, 0.06, 0.5, 0.08, 0.28)
        m.turret(x, 0.06, -0.6, 0.07, 0.22)
        m.engine(x, -0.02, -1.35, 0.08, 0.08, 0.14)
    for z in (-0.9, 0.2): m.block(-0.22, 0.22, -0.04, 0.03, z - 0.08, z + 0.08, 'metal')
    m.egg(0.16, 0.12, -0.5, 0.35, 'hull', y=0.12, taper=0.5)
    m.block(-0.08, 0.08, 0.17, 0.24, 0.1, 0.3, 'glass', (0.7, 0.6))
    m.block(-0.012, 0.012, 0.24, 0.5, -0.3, -0.26, 'metal')

def destroyer_z(m):  # lighthouse: a long hull with a tall beacon tower and a glowing lamp at its top
    m.block(-0.25, 0.25, -0.13, 0.07, -1.35, 0.55)
    m.block(-0.25, 0.25, -0.13, 0.07, 0.55, 1.35, 'hull', (0.25, 0.45), (0, -0.03))
    m.block(-0.18, 0.18, -0.2, -0.13, -1.2, 0.9, 'metal', (0.5, 1))
    m.block(-0.1, 0.1, 0.07, 0.55, -0.55, -0.35, 'hull', (0.7, 1))                                # the tower
    for y in (0.2, 0.35): m.block(-0.105, 0.105, y, y + 0.03, -0.56, -0.34, 'accent')
    m.block(-0.08, 0.08, 0.55, 0.62, -0.53, -0.37, 'metal')
    m.egg(0.07, 0.06, -0.52, -0.38, 'glow', y=0.68)
    m.block(-0.09, 0.09, 0.74, 0.77, -0.54, -0.36, 'metal', (0.4, 1))
    for z in (0.2, 0.75): m.turret(0, 0.07, z, 0.1, 0.32)
    for sd in (-1, 1): m.turret(sd * 0.17, 0.07, -0.95, 0.07, 0.2)
    for x in (-0.16, 0, 0.16): m.engine(x, -0.03, -1.35, 0.07, 0.07, 0.12)

def battleship_v(m):  # ring citadel: a broad hull through a great armoured ring that bristles with guns
    m.block(-0.36, 0.36, -0.18, 0.1, -1.45, 0.7)
    m.block(-0.36, 0.36, -0.18, 0.1, 0.7, 1.4, 'hull', (0.3, 0.5), (0, -0.04))
    m.ring(-0.3, 0.6, 0.13, 16, 'hull', 0.2)
    m.ring(-0.3, 0.6, 0.135, 16, 'accent', 0.05)
    for k in (0, 2, 4, 6):
        a = 2 * math.pi * k / 8 + math.pi / 8
        m.turret(0.6 * math.cos(a), 0.6 * math.sin(a) + 0.12, -0.3, 0.07, 0.2)
    m.block(-0.15, 0.15, 0.1, 0.3, 0.1, 0.5, 'hull', (0.85, 1))
    m.block(-0.12, 0.12, 0.22, 0.27, 0.5, 0.52, 'glass')
    m.turret(0, 0.1, 0.85, 0.13, 0.4)
    m.block(-0.4, 0.4, -0.22, 0.14, -1.65, -1.45, 'metal')
    for x in (-0.27, -0.09, 0.09, 0.27): m.engine(x, -0.04, -1.65, 0.08, 0.09, 0.12)

def battleship_w(m):  # triple hull: three long hulls side by side, the middle one raised and crowned
    for x, y, l in ((-0.36, -0.06, 1.0), (0.0, 0.06, 1.4), (0.36, -0.06, 1.0)):
        m.block(x - 0.14, x + 0.14, y - 0.12, y + 0.1, -1.5, l - 0.4)
        m.block(x - 0.14, x + 0.14, y - 0.12, y + 0.1, l - 0.4, l, 'hull', (0.2, 0.5))
        m.block(x - 0.145, x + 0.145, y + 0.07, y + 0.1, -1.3, l - 0.6, 'accent', (1, 1)) if x == 0 else None
        for z in (-0.8, 0.0): m.turret(x, y + 0.1, z + (0.3 if x else 0), 0.09, 0.3)
        m.engine(x, y - 0.02, -1.5, 0.09, 0.09, 0.14)
    for z in (-1.2, -0.4, 0.4): m.block(-0.36, 0.36, -0.1, -0.02, z - 0.06, z + 0.06, 'metal')
    m.block(-0.11, 0.11, 0.16, 0.36, -1.1, -0.6, 'hull', (0.85, 1))
    m.block(-0.08, 0.08, 0.36, 0.5, -1.0, -0.7, 'hull', (0.8, 1))
    m.block(-0.07, 0.07, 0.42, 0.47, -0.7, -0.68, 'glass')
    m.turret(0, 0.16, 0.8, 0.12, 0.38)

def battleship_x(m):  # spine of guns: a long narrow ribbed hull carrying six big turrets in a row
    m.block(-0.3, 0.3, -0.16, 0.08, -1.55, 0.9)
    m.block(-0.3, 0.3, -0.16, 0.08, 0.9, 1.45, 'hull', (0.2, 0.5), (0, -0.04))
    for z in (-1.3, -1.0, -0.7, -0.4, -0.1, 0.2, 0.5, 0.8):
        for sd in (-1, 1): m.block(sd * 0.34 - 0.05, sd * 0.34 + 0.05, -0.2, 0.04, z - 0.04, z + 0.04, 'metal', (1, 0.8))
    m.block(-0.305, 0.305, 0.05, 0.08, -1.4, 0.8, 'accent', (0.95, 1))
    for i, z in enumerate((-1.05, -0.6, 0.0, 0.4, 0.8, 1.15)):
        if i == 2: continue
        m.turret(0, 0.08, z, 0.12 if abs(z) < 0.9 else 0.1, 0.36)
    m.block(-0.14, 0.14, 0.08, 0.4, -0.35, 0.1, 'hull', (0.8, 1))
    m.block(-0.1, 0.1, 0.3, 0.36, 0.1, 0.12, 'glass')
    m.block(-0.02, 0.02, 0.4, 0.7, -0.2, -0.15, 'metal')
    for x in (-0.18, 0, 0.18): m.engine(x, -0.04, -1.55, 0.09, 0.09, 0.14)

def battleship_y(m):  # galleon: a low gun-lined bow rising to a towering stern castle
    m.block(-0.42, 0.42, -0.2, 0.06, -1.5, 0.7)
    m.block(-0.42, 0.42, -0.2, 0.06, 0.7, 1.45, 'hull', (0.15, 0.5), (0, 0.02))
    m.block(-0.38, 0.38, 0.06, 0.28, -1.5, -0.6, 'hull', (0.95, 1))                               # stern castle
    m.block(-0.3, 0.3, 0.28, 0.48, -1.45, -0.85, 'hull', (0.9, 1))
    m.block(-0.2, 0.2, 0.48, 0.62, -1.35, -1.05, 'hull', (0.8, 1))
    for y in (0.15, 0.36): m.block(-0.385, 0.385, y, y + 0.04, -0.62, -0.6, 'glass') if y < 0.3 else m.block(-0.305, 0.305, y, y + 0.04, -0.87, -0.85, 'glass')
    m.block(-0.03, 0.03, 0.62, 0.95, -1.25, -1.15, 'metal', (0.3, 1))
    for z in (-0.4, -0.1, 0.2, 0.5):
        for sd in (-1, 1):
            m.block(sd * 0.42 - 0.02, sd * 0.42 + 0.02, -0.1, -0.04, z - 0.07, z + 0.07, 'void')
            m.turret(sd * 0.28, 0.06, z, 0.07, 0.2)
    m.turret(0, 0.06, 0.9, 0.12, 0.36)
    m.block(-0.43, 0.43, 0.02, 0.06, -0.55, 0.6, 'accent')
    for x in (-0.28, -0.09, 0.09, 0.28): m.engine(x, -0.06, -1.5, 0.08, 0.09, 0.12)

def battleship_z(m):  # anchor: a long shaft hull ending in a curved crossbar of guns, flukes at the bow
    m.block(-0.24, 0.24, -0.16, 0.1, -1.5, 0.6)
    m.block(-0.1, 0.1, 0.1, 0.3, -1.2, -0.4, 'hull', (0.8, 1))
    m.block(-0.08, 0.08, 0.2, 0.26, -0.4, -0.38, 'glass')
    m.block(-0.7, 0.7, -0.14, 0.08, 0.6, 0.85, 'hull', (1, 1))                                     # the crossbar
    for sd in (-1, 1):
        m.block(sd * 0.62 - 0.1, sd * 0.62 + 0.1, -0.14, 0.08, 0.85, 1.25, 'hull', (0.3, 0.6), (-sd * 0.12, 0))
        m.spike(sd * 0.5, -0.03, 1.2, 0.05, 0.25, 'metal', 0, -sd * 0.1)
        m.turret(sd * 0.45, 0.08, 0.72, 0.1, 0.3)
        m.block(sd * 0.72 - 0.03, sd * 0.72 + 0.03, -0.1, 0.04, 0.6, 0.85, 'accent')
    m.block(-0.2, 0.2, -0.14, 0.08, 0.85, 1.4, 'hull', (0.15, 0.5))
    m.turret(0, 0.08, 0.72, 0.12, 0.4)
    m.block(-0.245, 0.245, 0.07, 0.1, -1.3, 0.5, 'accent')
    for z in (-0.2, 0.25): m.turret(0, 0.1, z, 0.1, 0.3)
    m.block(-0.36, 0.36, -0.2, 0.14, -1.7, -1.5, 'metal')
    for x in (-0.24, -0.08, 0.08, 0.24): m.engine(x, -0.03, -1.7, 0.07, 0.09, 0.12)

def carrier_v(m):  # angled deck: a main flight deck with a second deck branching off at an angle
    m.block(-0.4, 0.4, -0.16, 0.05, -1.3, 1.0)
    m.block(-0.4, 0.4, -0.16, 0.05, 1.0, 1.2, 'hull', (0.85, 0.6))
    m.block(-0.32, 0.32, -0.12, 0.02, 1.1, 1.19, 'void')
    m.block(-0.62, -0.3, -0.1, 0.05, -0.5, 0.55, 'hull', (1, 1), (-0.25, 0))                         # the angled deck
    m.block(-0.48, -0.44, 0.05, 0.065, -0.4, 0.5, 'accent', (1, 1), (-0.25, 0))
    m.block(-0.86, -0.56, -0.07, 0.02, 0.55, 0.6, 'void')
    for z in (-1.0, -0.6, -0.2, 0.2, 0.6): m.block(-0.02, 0.02, 0.05, 0.065, z, z + 0.2, 'accent')
    m.block(0.25, 0.38, 0.05, 0.35, -0.6, -0.1, 'hull', (0.85, 1))
    m.block(0.27, 0.36, 0.25, 0.3, -0.1, -0.08, 'glass')
    m.block(0.3, 0.33, 0.35, 0.6, -0.45, -0.4, 'metal')
    m.turret(0.3, 0.05, 0.6, 0.07, 0.2)
    m.block(-0.42, 0.42, -0.2, 0.1, -1.5, -1.3, 'metal')
    for x in (-0.27, -0.09, 0.09, 0.27): m.engine(x, -0.05, -1.5, 0.07, 0.08, 0.1)

def carrier_w(m):  # beehive: a great rounded hull covered in rows of dark launch cells
    m.egg(0.5, 0.36, -1.35, 1.1, 'hull', taper=0.55, mid=0.45)
    for z in (-0.6, -0.2, 0.2, 0.6):
        for k in range(7):
            a = math.pi * (k + 0.5) / 7
            x, y = 0.47 * math.cos(a) * (1 - abs(z) * 0.3), 0.33 * math.sin(a) * (1 - abs(z) * 0.3)
            m.block(x - 0.04, x + 0.04, y - 0.035, y + 0.035, z - 0.06, z + 0.06, 'void')
    for z in (-0.4, 0.0, 0.4): m.ring(z, 0.48 * (1 - abs(z) * 0.3), 0.02, 14, 'accent', 0.015)
    m.egg(0.12, 0.08, 0.6, 1.0, 'glass', y=0.22, taper=0.5)
    m.block(-0.15, 0.15, -0.08, 0.08, 1.05, 1.15, 'void')
    for sd in (-1, 1): m.turret(sd * 0.28, 0.25, -0.5, 0.07, 0.2)
    for x in (-0.2, 0, 0.2): m.engine(x, 0, -1.35, 0.08, 0.08, 0.12)

def carrier_x(m):  # catapult: a compact hangar hull with two long launch rails reaching far past the bow
    m.block(-0.45, 0.45, -0.2, 0.15, -1.35, 0.2)
    m.block(-0.45, 0.45, -0.2, 0.15, 0.2, 0.4, 'hull', (0.85, 0.8))
    for sd in (-1, 1):
        x = sd * 0.25
        m.block(x - 0.06, x + 0.06, -0.05, 0.05, 0.3, 1.3, 'metal')                                 # the rails
        m.block(x - 0.02, x + 0.02, 0.05, 0.07, 0.3, 1.25, 'glow')
        for z in (0.6, 0.95): m.block(x - 0.08, x + 0.08, -0.07, 0.07, z - 0.04, z + 0.04, 'accent')
        m.block(x - 0.1, x + 0.1, -0.1, 0.08, 0.36, 0.42, 'void')
    m.block(-0.25, 0.25, -0.03, 0.03, 1.05, 1.1, 'metal')
    m.block(-0.46, 0.46, 0.12, 0.16, -1.2, 0.1, 'accent', (0.9, 1))
    m.block(-0.14, 0.14, 0.15, 0.35, -1.1, -0.6, 'hull', (0.85, 1))
    m.block(-0.1, 0.1, 0.26, 0.31, -0.6, -0.58, 'glass')
    for sd in (-1, 1): m.turret(sd * 0.32, 0.15, -0.3, 0.07, 0.2)
    m.block(-0.46, 0.46, -0.24, 0.18, -1.55, -1.35, 'metal')
    for x in (-0.3, -0.1, 0.1, 0.3): m.engine(x, -0.03, -1.55, 0.08, 0.09, 0.1)

def carrier_y(m):  # whale: a fat rounded hull with a long dorsal ridge and hangar mouths along the belly
    m.egg(0.46, 0.3, -1.4, 1.2, 'hull', taper=0.45, mid=0.55)
    m.block(-0.06, 0.06, 0.25, 0.36, -1.1, 0.7, 'accent', (0.6, 0.5))
    for z in (-0.7, -0.2, 0.3): m.block(-0.3, 0.3, -0.31, -0.25, z - 0.15, z + 0.15, 'void')
    for sd in (-1, 1):
        m.block(sd * 0.32 - 0.04, sd * 0.32 + 0.04, 0.08, 0.12, 0.7, 0.8, 'glass')
        m.plate(sd, 0.4, -0.1, 0.25, 0.75, -0.2, 0.0, -0.1, 0.025, 'hull', -0.2)                     # pectoral fins
    m.plate(-1, 0.05, -1.35, -1.15, 0.45, -1.6, -1.45, 0.0, 0.025, 'accent')                          # tail flukes
    m.plate(1, 0.05, -1.35, -1.15, 0.45, -1.6, -1.45, 0.0, 0.025, 'accent')
    m.turret(0, 0.3, 0.3, 0.07, 0.22)
    for x in (-0.15, 0.15): m.engine(x, 0, -1.35, 0.08, 0.08, 0.1)

def carrier_z(m):  # nest: a central hull with a crown of drone pods docked around it on short arms
    m.block(-0.28, 0.28, -0.18, 0.12, -1.35, 0.9)
    m.block(-0.28, 0.28, -0.18, 0.12, 0.9, 1.2, 'hull', (0.5, 0.6))
    m.block(-0.2, 0.2, -0.12, 0.06, 1.15, 1.19, 'void')
    for z in (-0.8, -0.2, 0.4):
        for sd in (-1, 1):
            for y in (-0.15, 0.15):
                x = sd * 0.5
                xb(m, sd * 0.28, x, y - 0.02, y + 0.02, z - 0.03, z + 0.03, 'metal')
                m.egg(0.08, 0.07, z - 0.18, z + 0.18, 'hull' if y > 0 else 'accent', x=x, y=y, taper=0.5)
    m.block(-0.12, 0.12, 0.12, 0.32, -1.0, -0.5, 'hull', (0.85, 1))
    m.block(-0.1, 0.1, 0.24, 0.29, -0.5, -0.48, 'glass')
    m.turret(0, 0.12, 0.6, 0.09, 0.28)
    m.block(-0.3, 0.3, -0.22, 0.16, -1.55, -1.35, 'metal')
    for x in (-0.18, 0, 0.18): m.engine(x, -0.03, -1.55, 0.08, 0.09, 0.1)


VARIANTS = {t: [globals()[f'{t}_{c}'] for c in 'bcdefghijklmnopqrstuvwxyz'] for t in
            ('scout', 'fighter', 'heavy', 'corvette', 'frigate', 'gunboat', 'destroyer', 'battleship', 'carrier')}

MODELS = {'scout': scout, 'fighter': fighter, 'heavy': heavy, 'corvette': corvette, 'frigate': frigate,
          'gunboat': gunboat, 'destroyer': destroyer, 'battleship': battleship, 'carrier': carrier,
          'lurker': lurker, 'maw': maw, 'defense': defense, **VOID_MODELS}

# ---------------------------------------------------------------- rendering
def render(model_fn, pal, yaw_deg):
    m = Model(); model_fn(m)
    yaw, pitch = math.radians(yaw_deg), math.radians(PITCH)
    def rot(v):
        x, y, z = v
        x, z = x * math.cos(yaw) + z * math.sin(yaw), -x * math.sin(yaw) + z * math.cos(yaw)
        y, z = y * math.cos(pitch) - z * math.sin(pitch), y * math.sin(pitch) + z * math.cos(pitch)
        return np.array([x, y, z])

    faces = []
    for verts, mat, over in m.parts:
        P = [rot(v) for v in verts]
        C = sum(P) / 8
        for fi, f in enumerate(FACES):
            q = [P[i] for i in f]
            n = np.cross(q[1] - q[0], q[2] - q[0])
            if np.linalg.norm(n) < 1e-9: n = np.cross(q[2] - q[0], q[3] - q[0])
            if np.linalg.norm(n) < 1e-9: continue
            n = n / np.linalg.norm(n)
            if np.dot(n, sum(q) / 4 - C) < 0: n = -n
            if n[2] > 0.02: continue                       # facing away
            faces.append((q, n, over.get(fi, mat)))

    pxu = PXU * SS
    pts = np.array([[p[0], p[1]] for q, n, mt in faces for p in q] + [list(rot(e))[:2] for e in m.exhausts] or [[0, 0]])
    minx, maxy = pts[:, 0].min(), pts[:, 1].max()
    ox, oy = -minx * pxu + 2 * SS, maxy * pxu + 2 * SS
    W = int((pts[:, 0].max() - minx) * pxu) + 4 * SS
    H = int((maxy - pts[:, 1].min()) * pxu) + 4 * SS
    W, H = (W + SS - 1) // SS * SS, (H + SS - 1) // SS * SS
    zbuf = np.full((H, W), np.inf); fid = np.full((H, W), -1, int)
    colours = []
    for k, (q, n, mt) in enumerate(faces):
        ramp = pal[mt]
        lam = max(0.0, float(np.dot(n, LIGHT)))
        idx = min(len(ramp) - 1, 1 if lam > 0.2 else 0) if mt in ('glow', 'void') else min(len(ramp) - 1, int(round((0.18 + 0.82 * lam) * (len(ramp) - 1))))
        colours.append((mt, idx))
        S = [np.array([ox + p[0] * pxu, oy - p[1] * pxu, p[2]]) for p in q]
        for tri in ((S[0], S[1], S[2]), (S[0], S[2], S[3])):
            (x0, y0, z0), (x1, y1, z1), (x2, y2, z2) = tri
            den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
            if abs(den) < 1e-9: continue
            bx0, bx1 = max(0, int(min(x0, x1, x2))), min(W - 1, int(max(x0, x1, x2)) + 1)
            by0, by1 = max(0, int(min(y0, y1, y2))), min(H - 1, int(max(y0, y1, y2)) + 1)
            if bx1 < bx0 or by1 < by0: continue
            X, Y = np.meshgrid(np.arange(bx0, bx1 + 1) + 0.5, np.arange(by0, by1 + 1) + 0.5)
            a1 = ((y1 - y2) * (X - x2) + (x2 - x1) * (Y - y2)) / den
            a2 = ((y2 - y0) * (X - x2) + (x0 - x2) * (Y - y2)) / den
            a3 = 1 - a1 - a2
            inside = (a1 >= -1e-6) & (a2 >= -1e-6) & (a3 >= -1e-6)
            Z = a1 * z0 + a2 * z1 + a3 * z2
            sz, sf = zbuf[by0:by1 + 1, bx0:bx1 + 1], fid[by0:by1 + 1, bx0:bx1 + 1]
            upd = inside & (Z < sz)
            sz[upd] = Z[upd]; sf[upd] = k

    # reduce: each pixel takes the face covering most of it
    nh, nw = H // SS, W // SS
    blocks = fid.reshape(nh, SS, nw, SS).transpose(0, 2, 1, 3).reshape(nh, nw, SS * SS)
    zb = zbuf.reshape(nh, SS, nw, SS).transpose(0, 2, 1, 3).reshape(nh, nw, SS * SS)
    face_at = np.full((nh, nw), -1, int); depth_at = np.full((nh, nw), np.inf)
    for y in range(nh):
        for x in range(nw):
            b = blocks[y, x]; solid = b[b >= 0]
            if len(solid) < SS * SS * 0.4: continue
            vals, cnt = np.unique(solid, return_counts=True)
            face_at[y, x] = vals[cnt.argmax()]
            depth_at[y, x] = zb[y, x][b == face_at[y, x]].mean()
    pad = 14
    out = np.zeros((nh + 2 * pad, nw + 2 * pad, 4), np.uint8)
    for y in range(nh):
        for x in range(nw):
            k = face_at[y, x]
            if k < 0: continue
            mt, idx = colours[k]
            # panel lines: darker where a face in front of this one begins
            for dy, dx in ((-1, 0), (0, -1), (1, 0), (0, 1)):
                yy, xx = y + dy, x + dx
                if 0 <= yy < nh and 0 <= xx < nw and face_at[yy, xx] >= 0 and face_at[yy, xx] != k \
                        and depth_at[yy, xx] < depth_at[y, x] - 0.01 and colours[face_at[yy, xx]][0] != 'glow':
                    if mt in ('hull', 'metal', 'accent'): idx = max(0, idx - 2)
                    break
            out[y + pad, x + pad] = rgb(pal[mt][idx]) + (255,)

    # outline and rim light
    alpha = out[:, :, 3] > 0
    H2, W2 = alpha.shape
    nb = lambda y, x: 0 <= y < H2 and 0 <= x < W2 and alpha[y, x]
    lut = {rgb(c): (name, i) for name, r in pal.items() if isinstance(r, list) for i, c in enumerate(r)}
    o = out.copy()
    for y in range(H2):
        for x in range(W2):
            if alpha[y, x]:
                info = lut.get(tuple(out[y, x, :3]))
                if info and info[0] in ('hull', 'accent') and info[1] >= 2 and (not nb(y - 1, x) or not nb(y, x - 1)):
                    r = pal[info[0]]; o[y, x] = rgb(r[min(len(r) - 1, info[1] + 2)]) + (255,)
            elif nb(y + 1, x) or nb(y - 1, x) or nb(y, x + 1) or nb(y, x - 1):
                o[y, x] = rgb(pal['outline'][0]) + (255,)

    # engine glow: a dithered halo around each exhaust, behind the hull
    inner, outer = rgb(pal['halo'][0]), rgb(pal['halo'][1])
    bayer = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]
    R = max(6, int(PXU * 0.24))
    for e in m.exhausts:
        p = rot(e)
        gy, gx = int((oy - p[1] * pxu) / SS) + pad, int((ox + p[0] * pxu) / SS) + pad
        for dy in range(-R, R + 1):
            for dx in range(-R, R + 1):
                Y, X = gy + dy, gx + dx
                if not (0 <= Y < H2 and 0 <= X < W2) or o[Y, X, 3]: continue
                dist = math.hypot(dx, dy) / R
                if dist < 1 and bayer[Y % 4][X % 4] / 16 > dist * 1.15:
                    o[Y, X] = (inner + (255,)) if dist < 0.45 else (outer + (150,))
    img = Image.fromarray(o, 'RGBA')
    return img.crop(img.getbbox())

def main():
    import sheet
    root = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
    outdir = os.path.join(root, 'assets', 'ships')
    os.makedirs(outdir, exist_ok=True)
    images, counts = {}, {}
    for name, fn in MODELS.items():
        designs = [fn] + VARIANTS.get(name, [])
        counts[name] = len(designs)
        for v, f in enumerate(designs):
            key = name if v == 0 else f'{name}_{v + 1}'          # scout, scout_2 … scout_26
            img = render(f, TEMPLATE, VIEW)
            img.save(os.path.join(outdir, f'{key}.png'), optimize=True)
            images[key] = img.convert('RGBA')
            print(f'{key:13s} {img.size[0]}x{img.size[1]}')
    # one sheet for the game (assets/ships/sheet.png) and its index (js/shipsprites.js); v0.113
    png, js = sheet.write(root, images, RAMP_SIZES, {str(k): v for k, v in sorted(GREY_TABLE.items())}, counts)
    print(f'wrote assets/ships/sheet.png {png // 1024} KB and js/shipsprites.js {js // 1024} KB')

if __name__ == '__main__':
    main()
