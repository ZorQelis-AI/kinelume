# The projector: gears, plates, reels, sprockets, lens, bulb and fuse socket.
# Every gear has module 0.1 (tooth size), so two gears mesh when their axes are (N1 + N2) * 0.05 apart.
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *

reset()
MODULE = 0.1
BRASS = material('brass', '#c9983f', 1.0, 0.24)
BRASS_DARK = material('brass_dark', '#8a6428', 1.0, 0.36)
STEEL = material('steel', '#b9bec6', 1.0, 0.22)
STEEL_DARK = material('steel_dark', '#4a4e55', 1.0, 0.38)
ENAMEL = material('enamel', '#0d1013', 0.35, 0.28, coat=0.7)
RED = material('ruby', '#8d0f1c', 0.0, 0.08, transmission=0.6, ior=1.76)
GLASS = material('glass', '#ffffff', 0.0, 0.0, transmission=1.0, ior=1.5)
FILAMENT = material('filament', '#2a1a10', 0.0, 0.5, emission='#ffb25a', strength=1.0)
CERAMIC = material('ceramic', '#d9d2c4', 0.0, 0.35)
COPPER = material('copper', '#b4683a', 1.0, 0.25)

def involute(N, samples=7):
    """Outline of a gear whose teeth are true involutes (20 degree pressure angle), so meshing pairs roll without gaps."""
    rp = N * MODULE / 2
    rb = rp * math.cos(math.radians(20))
    ra = rp + MODULE * 0.95
    rf = rp - MODULE * 1.2
    inv = lambda r: 0 if r <= rb else math.sqrt((r / rb) ** 2 - 1) - math.atan(math.sqrt((r / rb) ** 2 - 1))
    half = math.pi / (2 * N) * 0.96 + inv(rp)
    out = []
    for k in range(N):
        c = 2 * math.pi * k / N
        start = max(rb, rf)
        flank = [(start + (ra - start) * i / (samples - 1)) for i in range(samples)]
        pitch = math.pi / N
        out.append((rf * math.cos(c - pitch), rf * math.sin(c - pitch)))
        out.append((rf * math.cos(c - half * 1.06), rf * math.sin(c - half * 1.06)))
        for r in flank: out.append((r * math.cos(c - half + inv(r)), r * math.sin(c - half + inv(r))))
        for r in reversed(flank): out.append((r * math.cos(c + half - inv(r)), r * math.sin(c + half - inv(r))))
        out.append((rf * math.cos(c + half * 1.06), rf * math.sin(c + half * 1.06)))
    return out, rp, rf

def spoke_windows(r0, r1, n, width, curved=0.0):
    holes = []
    for k in range(n):
        a0, a1 = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n
        loop = []
        steps = 14
        for i in range(steps + 1):
            a = a0 + math.asin(min(0.9, width / 2 / r1)) + (a1 - a0 - 2 * math.asin(min(0.9, width / 2 / r1))) * i / steps
            loop.append((r1 * math.cos(a + curved), r1 * math.sin(a + curved)))
        for i in range(steps + 1):
            a = a1 - math.asin(min(0.9, width / 2 / r0)) - (a1 - a0 - 2 * math.asin(min(0.9, width / 2 / r0))) * i / steps
            loop.append((r0 * math.cos(a), r0 * math.sin(a)))
        holes.append(rounded(loop, 0.05, 4))
    return holes

def gear(name, N, thickness, mat, spokes=5, style='spokes', hub=STEEL):
    outline, rp, rf = involute(N)
    holes = [circle(0.07, 32)]
    if style == 'spokes': holes += spoke_windows(0.3 if rp > 0.9 else 0.22, rf - 0.16, spokes, 0.14 if rp > 0.9 else 0.1, 0.18)
    elif style == 'holes':
        r = (rf + 0.2) / 2
        holes += [circle((rf - 0.2) * 0.3, 32, r * math.cos(2 * math.pi * k / spokes), r * math.sin(2 * math.pi * k / spokes)) for k in range(spokes)]
    body = add(name + '_body', extrude_loops(outline, holes, thickness, name), mat)
    bevel(body, 0.008, 2, 40); apply(body); smooth(body)
    parts = [body]
    if rp > 0.5:
        # A raised rim and hub break up the flat face.
        for side in (1, -1):
            z = side * thickness / 2
            rim = lathe([(rf - 0.12, z), (rf - 0.11, z + side * 0.02), (rf - 0.05, z + side * 0.02), (rf - 0.04, z)], 128)
            parts.append(smooth(add(name + '_rim', rim, mat)))
    h = thickness / 2 + 0.06
    hubr = 0.17 if rp > 0.9 else 0.13
    hubbm = lathe([(0.0, -h), (hubr - 0.02, -h), (hubr, -h + 0.02), (hubr, h - 0.02), (hubr - 0.02, h), (0.085, h), (0.075, h - 0.015), (0.075, h + 0.06), (0.06, h + 0.085), (0.0, h + 0.09)], 48)
    parts.append(smooth(add(name + '_hub', hubbm, hub)))
    return join(name, parts)

def screw(name, r, mat, at=(0, 0, 0)):
    head = add(name, lathe([(0, 0), (r, 0), (r, r * 0.35), (r * 0.92, r * 0.48), (r * 0.6, r * 0.6), (0, r * 0.64)], 40), mat)
    slot = add('slot', bmesh_box(r * 2.4, r * 0.22, r * 0.5), None, None, (0, 0, r * 0.62))
    boolean(head, slot)
    head.location = at
    head.rotation_euler = (0, 0, random.Random(str(at)).uniform(0, math.pi))
    return smooth(head)

# ---- gears ----
gear('gear48', 48, 0.16, BRASS, 6)
gear('gear36', 36, 0.14, BRASS, 5, 'holes')
gear('gear24', 24, 0.16, STEEL, 5)
gear('gear18', 18, 0.18, BRASS_DARK, 4, 'holes')
gear('gear12', 12, 0.24, STEEL_DARK, 4, 'solid')
gear('gear72', 72, 0.18, BRASS, 8)

# ---- escapement: a wheel of hooked teeth and the anchor that lets it through one tooth at a time ----
N = 20
outline = []
for k in range(N):
    c = 2 * math.pi * k / N
    for r, a in ((0.82, 0.0), (1.0, 0.05), (1.005, 0.075), (0.86, 0.13), (0.82, 0.2)):
        outline.append((r * math.cos(c + a), r * math.sin(c + a)))
wheel = add('escape', extrude_loops(outline, [circle(0.07, 32)] + spoke_windows(0.2, 0.7, 4, 0.09, 0.0), 0.08, 'escape'), STEEL)
bevel(wheel, 0.006, 2, 40); apply(wheel); smooth(wheel)
wheel = join('escape', [wheel, smooth(add('escape_hub', lathe([(0, -0.1), (0.12, -0.1), (0.12, 0.1), (0.07, 0.12), (0, 0.13)], 40), BRASS))])
arc = [(1.18 * math.sin(a), 1.18 * math.cos(a) - 0.0) for a in [math.radians(x) for x in range(-52, 53, 4)]]
inner = [(1.06 * math.sin(a), 1.06 * math.cos(a) - 0.02) for a in [math.radians(x) for x in range(48, -49, -4)]]
anchor = add('anchor_body', extrude_loops(rounded([(p[0], p[1]) for p in [(-0.98, 0.62), *arc[1:-1], (0.98, 0.62), *inner[1:-1]]], 0.02, 2), [], 0.1, 'anchor'), STEEL_DARK)
bevel(anchor, 0.01, 2, 40); apply(anchor); smooth(anchor)
hub = smooth(add('anchor_hub', lathe([(0, -0.1), (0.15, -0.1), (0.15, 0.1), (0.1, 0.12), (0, 0.13)], 40), BRASS, None, (0, 1.14, 0)))
jewels = [smooth(add('jewel', lathe([(0, -0.07), (0.06, -0.07), (0.06, 0.07), (0, 0.07)], 24), RED, None, (x, 0.66, 0))) for x in (-0.93, 0.93)]
join('anchor', [anchor, hub, *jewels])

# ---- balance wheel with a hairspring ----
rim = lathe([(0.86, -0.06), (0.98, -0.06), (1.0, -0.04), (1.0, 0.04), (0.98, 0.06), (0.86, 0.06), (0.84, 0.04), (0.84, -0.04)], 128, True)
parts = [smooth(add('balance_rim', rim, BRASS))]
for a in (0, math.pi / 2):
    arm = bevel(add('arm', bmesh_box(1.72, 0.09, 0.05), BRASS, None, (0, 0, 0), (0, 0, a)), 0.01)
    apply(arm); parts.append(smooth(arm))
for k in range(12):
    a = 2 * math.pi * (k + 0.5) / 12
    parts.append(smooth(add('weight', lathe([(0, 0), (0.04, 0), (0.04, 0.06), (0.03, 0.07), (0, 0.07)], 20), STEEL, None, (1.0 * math.cos(a), 1.0 * math.sin(a), 0), (0, math.pi / 2, a))))
parts.append(smooth(add('balance_hub', lathe([(0, -0.14), (0.1, -0.14), (0.1, 0.1), (0.05, 0.16), (0, 0.17)], 32), STEEL)))
join('balance', parts)
turns = 7
pts = [((0.12 + 0.62 * t) * math.cos(2 * math.pi * turns * t), (0.12 + 0.62 * t) * math.sin(2 * math.pi * turns * t), 0) for t in [i / 600 for i in range(601)]]
smooth(add('hairspring', tube(pts, 0.008, 6), STEEL), 60)

# ---- screws, pillars ----
screw('screw', 0.12, STEEL)
smooth(add('pillar', lathe([(0, -0.5), (0.14, -0.5), (0.14, -0.42), (0.085, -0.36), (0.07, -0.1), (0.1, 0.0), (0.07, 0.1), (0.085, 0.36), (0.14, 0.42), (0.14, 0.5), (0, 0.5)], 40), BRASS))
smooth(add('jewel_cup', lathe([(0.0, 0.0), (0.2, 0.0), (0.21, 0.015), (0.2, 0.03), (0.13, 0.03), (0.11, 0.012), (0, 0.012)], 48), BRASS))
smooth(add('jewel_stone', lathe([(0, 0.0), (0.105, 0.0), (0.1, 0.02), (0.05, 0.035), (0, 0.04)], 40), RED))

# ---- reel: two pressed discs on a core ----
def reel(name, R):
    windows = []
    for k in range(5):
        c = 2 * math.pi * k / 5
        rr = R * 0.56
        windows.append(circle(R * 0.235, 40, rr * math.cos(c), rr * math.sin(c)))
        windows.append(circle(R * 0.075, 24, R * 0.8 * math.cos(c + math.pi / 5), R * 0.8 * math.sin(c + math.pi / 5)))
    parts = []
    for side in (1, -1):
        disc = add('disc', extrude_loops(circle(R, 160), [circle(0.07, 32)] + windows, 0.03, 'disc'), STEEL, None, (0, 0, side * 0.24))
        bevel(disc, 0.01, 2, 40); apply(disc); parts.append(smooth(disc))
        edge = lathe([(R - 0.03, side * 0.24 - 0.028), (R + 0.015, side * 0.24 - 0.02), (R + 0.015, side * 0.24 + 0.02), (R - 0.03, side * 0.24 + 0.028)], 160, True)
        parts.append(smooth(add('edge', edge, STEEL)))
    parts.append(smooth(add('core', lathe([(0, -0.3), (0.16, -0.3), (0.16, 0.3), (0.1, 0.33), (0, 0.34)], 48), BRASS)))
    parts.append(smooth(add('drum', lathe([(R * 0.26, -0.22), (R * 0.26, 0.22)], 96), STEEL_DARK)))
    return join(name, parts)
reel('reel', 1.6)

# ---- sprocket roller: teeth that pull the film by its holes (16 teeth, one every 0.1885) ----
r = 0.48
drum = smooth(add('drum', lathe([(0, -0.24), (r - 0.03, -0.24), (r, -0.22), (r, -0.13), (r - 0.05, -0.11), (r - 0.05, 0.11), (r, 0.13), (r, 0.22), (r - 0.03, 0.24), (0.2, 0.24), (0.18, 0.28), (0, 0.3)], 96), STEEL))
teeth = [drum]
for k in range(16):
    a = 2 * math.pi * k / 16
    for z in (-0.175, 0.175):
        t = add('tooth', lathe([(0, 0), (0.028, 0), (0.024, 0.05), (0.01, 0.075), (0, 0.078)], 12), STEEL, None, (r * math.cos(a), r * math.sin(a), z), (0, math.pi / 2, a))
        teeth.append(smooth(t))
join('sprocket', teeth)
smooth(add('roller', lathe([(0, -0.26), (0.2, -0.26), (0.22, -0.24), (0.22, -0.2), (0.16, -0.18), (0.16, 0.18), (0.22, 0.2), (0.22, 0.24), (0.2, 0.26), (0.08, 0.26), (0.06, 0.3), (0, 0.31)], 64), BRASS_DARK))

# ---- lens barrel: knurled focus ring, stepped body, glass. Looks along +z. ----
def ridged(r, depth, n, z0, z1):
    bm = bmesh.new()
    rings = []
    for z, k in ((z0, 0.6), (z0 + 0.015, 1), (z1 - 0.015, 1), (z1, 0.6)):
        ring = []
        for i in range(n * 4):
            a = 2 * math.pi * i / (n * 4)
            ring.append(bm.verts.new(((r + (depth * k if i % 4 < 2 else 0)) * math.cos(a), (r + (depth * k if i % 4 < 2 else 0)) * math.sin(a), z)))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for i in range(len(a)): bm.faces.new((a[i], a[(i + 1) % len(a)], b[(i + 1) % len(a)], b[i]))
    return bm
parts = [
    smooth(add('barrel', lathe([(0.62, -1.3), (0.8, -1.3), (0.82, -1.28), (0.82, -0.9), (0.9, -0.88), (0.92, -0.86), (0.92, -0.2), (0.9, -0.18), (0.98, -0.1), (1.0, -0.08), (1.0, 0.62), (1.06, 0.7), (1.08, 0.72), (1.08, 0.94), (1.06, 0.96), (1.0, 0.96), (0.98, 0.94), (0.94, 0.7), (0.84, 0.55), (0.84, 0.3), (0.8, 0.28), (0.8, -0.2), (0.62, -0.3)], 128, True), ENAMEL)),
    smooth(add('knurl', ridged(1.0, 0.035, 72, 0.0, 0.5), ENAMEL), 20),
    smooth(add('ring1', lathe([(0.925, -0.8), (0.945, -0.79), (0.945, -0.72), (0.925, -0.71)], 128), BRASS)),
    smooth(add('ring2', lathe([(1.082, 0.78), (1.095, 0.79), (1.095, 0.86), (1.082, 0.87)], 128), BRASS)),
    smooth(add('retainer', lathe([(0.8, 0.36), (0.8, 0.32), (0.845, 0.3), (0.845, 0.38)], 128, True), STEEL_DARK)),
]
join('barrel', parts)
def lens_glass(name, R, front, back, z):
    sag = lambda r, c: (abs(c) - math.sqrt(c * c - r * r)) * (1 if c > 0 else -1)
    prof = [(R * i / 24, z - sag(R * i / 24, front) + 0.12) for i in range(25)] + [(R * i / 24, z + sag(R * i / 24, back) - 0.12) for i in range(24, -1, -1)]
    return smooth(add(name, lathe(prof, 96), GLASS), 60)
lens_glass('lens_front', 0.8, 1.5, 2.2, 0.42)
lens_glass('lens_back', 0.6, 1.6, -3.0, -0.7)

# ---- bulb: blown glass, screw base, supports and a coiled filament ----
prof = [(0.0, 1.46), (0.16, 1.44), (0.36, 1.36), (0.55, 1.2), (0.68, 0.98), (0.73, 0.72), (0.69, 0.45), (0.57, 0.18), (0.42, -0.1), (0.31, -0.32), (0.27, -0.5), (0.27, -0.62)]
def spline(points, per=8):
    out = []
    for i in range(len(points) - 1):
        p0, p1, p2, p3 = points[max(0, i - 1)], points[i], points[i + 1], points[min(len(points) - 1, i + 2)]
        for k in range(per):
            t = k / per
            out.append(tuple(0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t ** 3) for j in (0, 1)))
    out.append(points[-1])
    out[0] = (0.0, out[0][1])
    return [(max(0, r), z) for r, z in out]
smooth(add('bulb_glass', lathe(spline(prof), 96), GLASS), 80)
thread = []
for i in range(0, 5 * 48 + 1):
    a = 2 * math.pi * i / 48
    thread.append((0.275 * math.cos(a), 0.275 * math.sin(a), -0.66 - 0.085 * a / (2 * math.pi)))
base = [
    smooth(add('sleeve', lathe([(0.0, -0.58), (0.3, -0.58), (0.31, -0.6), (0.3, -0.64), (0.27, -0.66), (0.262, -1.1), (0.2, -1.16), (0, -1.16)], 64), BRASS)),
    smooth(add('thread', tube(thread, 0.032, 10), BRASS), 60),
    smooth(add('insulator', lathe([(0.2, -1.16), (0.14, -1.22), (0, -1.22)], 40), ENAMEL)),
    smooth(add('contact', lathe([(0.09, -1.21), (0.08, -1.26), (0, -1.27)], 32), STEEL)),
]
join('bulb_base', base)
stem = [smooth(add('stem', lathe([(0, 0.2), (0.05, 0.19), (0.055, 0.1), (0.05, -0.1), (0.09, -0.35), (0.2, -0.56), (0.25, -0.6)], 40), GLASS))]
join('bulb_stem', stem)
wires = []
for sx in (-1, 1):
    wires.append(smooth(add('lead', tube([(sx * 0.03, 0, -0.5), (sx * 0.035, 0, -0.1), (sx * 0.06, 0, 0.1), (sx * 0.2, 0, 0.45), (sx * 0.3, 0, 0.72), (sx * 0.3, 0.0, 0.76)], 0.012, 8), STEEL), 60))
for x in (-0.15, 0, 0.15):
    wires.append(smooth(add('support', tube([(0, 0, 0.18), (x * 0.5, 0.02, 0.4), (x, 0.0, 0.74 + (0.12 - abs(x) * 0.4))], 0.006, 6), STEEL), 60))
join('bulb_wires', wires)
fil = []
turns = 46
for i in range(turns * 14 + 1):
    t = i / (turns * 14)
    a = 2 * math.pi * turns * t
    x = -0.3 + 0.6 * t
    y = 0.76 + 0.1 * math.sin(math.pi * t) + 0.012 * math.sin(6 * math.pi * t)
    fil.append((x, 0.028 * math.cos(a), y + 0.028 * math.sin(a)))
smooth(add('bulb_filament', tube(fil, 0.0075, 8), FILAMENT), 80)

# ---- socket the fuse burns into: ceramic ring with copper terminals ----
parts = [
    smooth(add('cup', lathe([(0, -0.2), (0.55, -0.2), (0.6, -0.15), (0.6, 0.12), (0.55, 0.18), (0.42, 0.18), (0.38, 0.14), (0.36, -0.06), (0, -0.06)], 96), CERAMIC)),
    smooth(add('collar', lathe([(0.37, -0.05), (0.4, 0.2), (0.4, 0.24), (0.34, 0.24), (0.33, -0.05)], 96), COPPER)),
    smooth(add('flange', lathe([(0.58, -0.22), (0.86, -0.22), (0.88, -0.2), (0.88, -0.14), (0.84, -0.1), (0.6, -0.1)], 96), BRASS_DARK)),
]
for k in range(4):
    a = math.pi / 4 + k * math.pi / 2
    parts.append(screw('s', 0.07, STEEL, (0.73 * math.cos(a), 0.73 * math.sin(a), -0.1)))
join('socket', parts)

export('machine.glb')
