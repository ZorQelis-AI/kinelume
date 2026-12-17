# The island: terrain, a lighthouse in separate storeys, houses, a windmill, trees, rocks, boats, a pier and a gull.
# Also writes models/island.json: where every tree, house and rock stands (three.js axes: y up).
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
from mathutils import noise

reset()
rng = random.Random(11)
WHITE = material('plaster', '#f1e9dc', 0, 0.75)
RED = material('red_paint', '#c23a2a', 0, 0.45)
ROOF = [material('roof_a', '#b4512f', 0, 0.7), material('roof_b', '#3f5266', 0, 0.6), material('roof_c', '#8c3b2c', 0, 0.7)]
WALL = [material('wall_a', '#f0e4cf', 0, 0.8), material('wall_b', '#e3b98a', 0, 0.8), material('wall_c', '#c9d6d6', 0, 0.8), material('wall_d', '#e2a08a', 0, 0.8)]
WINDOW = material('window', '#1c2733', 0, 0.2, emission='#ffc470', strength=1.0)
WOOD = material('wood', '#6f4a2d', 0, 0.8)
DARK = material('dark_metal', '#22262c', 0.8, 0.4)
LAMP = material('lamp', '#ffffff', 0, 0.2, emission='#ffe3b0', strength=1.0)
GLASS = material('lantern_glass', '#ffffff', 0, 0.02)
STONE = material('stone', '#8d8377', 0, 0.9)
SAIL = material('sail', '#f6efe2', 0, 0.8)
HULL = material('hull', '#24476b', 0, 0.45)
PINE = material('pine', '#2f5a3a', 0, 0.9)
LEAF = material('leaf', '#5f8a3c', 0, 0.9)
CYPRESS = material('cypress', '#3c6a3e', 0, 0.9)
LAND = material('land', '#7fa04f', 0, 0.95)

def ss(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)

def fbm(x, y, o=5, z=0.0): return noise.fractal((x, y, z), 1.0, 2.1, o)

def height(x, y):
    r, a = math.hypot(x, y), math.atan2(y, x)
    edge = 5.6 + 1.1 * fbm(math.cos(a) * 1.3, math.sin(a) * 1.3, 3, 4.2) + 0.35 * fbm(x * 0.9, y * 0.9, 3, 8.0)
    # A bay bitten out of the south-east shore, where the village is.
    edge -= 2.0 * math.exp(-((a + 0.72) / 0.36) ** 2)
    d = r / edge
    land = ss(1.08, 0.7, d)
    h = -1.5 + 1.72 * land + 0.4 * land * max(-0.3, fbm(x * 0.45, y * 0.45, 5))
    # The wooded hill behind the village.
    h += 1.35 * land * math.exp(-((x - 1.3) ** 2 + (y - 2.3) ** 2) / 3.6)
    # The headland: a plateau with cliffs, for the lighthouse.
    q = math.hypot((x + 2.7) * 0.9, (y - 0.9) * 0.8) + 0.45 * fbm(x * 1.1, y * 1.1, 4, 2.0)
    top = 1.75 + 0.1 * fbm(x, y, 3)
    k = ss(1.95, 1.25, q)
    h = h * (1 - k) + max(h, top) * k
    # Rock ledges on the steep parts.
    if 0.02 < k < 0.98:
        step = 0.22
        f = h / step
        led = (math.floor(f) + ss(0.25, 0.75, f - math.floor(f))) * step
        h = h * 0.35 + led * 0.65 + 0.05 * fbm(x * 4, y * 4, 3)
    return h

# ---- terrain: a fine grid, cut off under the water ----
SIZE, N = 15.0, 300
bm = bmesh.new()
grid = [[bm.verts.new((-SIZE / 2 + SIZE * i / N, -SIZE / 2 + SIZE * j / N, height(-SIZE / 2 + SIZE * i / N, -SIZE / 2 + SIZE * j / N))) for j in range(N + 1)] for i in range(N + 1)]
for i in range(N):
    for j in range(N):
        q = (grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1])
        if max(v.co.z for v in q) > -1.35: bm.faces.new(q)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
terrain = add('terrain', bm, LAND)
for p in terrain.data.polygons: p.use_smooth = True

def normal(x, y, e=0.06):
    return Vector((height(x - e, y) - height(x + e, y), height(x, y - e) - height(x, y + e), 2 * e)).normalized()

# ---- lighthouse, in storeys that can land on each other ----
LH = []
def storey(name, parts):
    o = join(name, parts); LH.append(name); return o
def wall(r0, r1, z0, z1, mat, lip=0.0):
    prof = [(r0 - 0.05, z0), (r0, z0), (r1, z1), (r1 - 0.05, z1)]
    return smooth(add('wall', lathe(prof, 64, True), mat))
storey('lh_0', [smooth(add('plinth', lathe([(0, 0), (0.62, 0), (0.62, 0.12), (0.56, 0.16), (0.5, 0.2), (0.0, 0.2)], 64), STONE))])
R = lambda z: 0.46 - 0.2 * (z / 2.6)
for k in range(5):
    z0, z1 = 0.2 + k * 0.5, 0.2 + (k + 1) * 0.5
    parts = [wall(R(z0), R(z1), z0, z1, RED if k % 2 else WHITE)]
    if k in (1, 3):
        parts.append(bevel(add('win', bmesh_box(0.1, 0.05, 0.17), WINDOW, None, (0, -R(z0 + 0.25) + 0.005, z0 + 0.25)), 0.01))
    if k == 0:
        parts.append(bevel(add('door', bmesh_box(0.2, 0.06, 0.34), WOOD, None, (0, -R(0.4), 0.37)), 0.015))
        parts.append(bevel(add('lintel', bmesh_box(0.26, 0.08, 0.05), STONE, None, (0, -R(0.4), 0.56)), 0.01))
    storey(f'lh_{k + 1}', parts)
gal = [smooth(add('deck', lathe([(0.2, 2.7), (0.3, 2.7), (0.42, 2.8), (0.44, 2.82), (0.44, 2.86), (0.0, 2.86)], 64), DARK))]
gal.append(smooth(add('rail', tube([(0.42 * math.cos(2 * math.pi * i / 64), 0.42 * math.sin(2 * math.pi * i / 64), 3.04) for i in range(64)], 0.009, 6, True), DARK), 60))
gal.append(smooth(add('rail2', tube([(0.42 * math.cos(2 * math.pi * i / 64), 0.42 * math.sin(2 * math.pi * i / 64), 2.95) for i in range(64)], 0.006, 6, True), DARK), 60))
for i in range(16):
    a = 2 * math.pi * i / 16
    gal.append(smooth(add('post', tube([(0.42 * math.cos(a), 0.42 * math.sin(a), 2.85), (0.42 * math.cos(a), 0.42 * math.sin(a), 3.04)], 0.008, 6), DARK)))
storey('lh_6', gal)
lantern = [smooth(add('base', lathe([(0.0, 2.86), (0.23, 2.86), (0.23, 2.94), (0.0, 2.94)], 48), WHITE))]
for i in range(8):
    a = 2 * math.pi * i / 8
    lantern.append(smooth(add('bar', tube([(0.21 * math.cos(a), 0.21 * math.sin(a), 2.93), (0.21 * math.cos(a), 0.21 * math.sin(a), 3.28)], 0.01, 6), DARK)))
storey('lh_7', lantern)
smooth(add('lh_lamp', lathe([(0, 2.98), (0.07, 2.99), (0.1, 3.06), (0.11, 3.1), (0.1, 3.15), (0.07, 3.22), (0, 3.23)], 32), LAMP)); LH.append('lh_lamp')
smooth(add('lh_glass', lathe([(0.2, 2.94), (0.2, 3.28)], 48), GLASS)); LH.append('lh_glass')
storey('lh_8', [smooth(add('dome', lathe([(0.0, 3.27), (0.27, 3.27), (0.28, 3.29), (0.25, 3.33), (0.18, 3.43), (0.08, 3.5), (0.03, 3.52), (0.03, 3.57), (0.05, 3.6), (0.03, 3.63), (0.008, 3.66), (0.005, 3.82), (0, 3.82)], 48), RED))])

# ---- houses ----
def house(name, w, d, h, roof, wall_mat, roof_mat, tower=False):
    body = add('body', extrude_loops([(-w / 2, 0), (w / 2, 0), (w / 2, h), (0, h + roof), (-w / 2, h)], [], d, 'body'), wall_mat)
    body.rotation_euler = (math.pi / 2, 0, 0)
    bevel(body, 0.008, 2)
    parts = [body]
    slope = math.atan2(roof, w / 2)
    length = math.hypot(w / 2, roof) + 0.07
    for s in (-1, 1):
        slab = add('roof', bmesh_box(length, d + 0.1, 0.035), roof_mat)
        slab.rotation_euler = (0, s * slope, 0)
        slab.location = (s * (w / 4 + 0.012), 0, h + roof / 2 + 0.005)
        parts.append(bevel(slab, 0.008, 2))
    ch = bevel(add('chimney', bmesh_box(0.06, 0.06, 0.2), STONE, None, (w * 0.22, d * 0.2, h + roof * 0.85)), 0.006)
    parts.append(ch)
    parts.append(bevel(add('door', bmesh_box(0.075, 0.03, 0.14), WOOD, None, (w * 0.18, -d / 2, 0.07)), 0.006))
    for x in ((-w * 0.22,) if w < 0.36 else (-w * 0.28, -w * 0.02)):
        parts.append(add('win', bmesh_box(0.06, 0.02, 0.07), WINDOW, None, (x, -d / 2, h * 0.55)))
    if h > 0.3:
        for x in (-w * 0.22, w * 0.22): parts.append(add('win', bmesh_box(0.055, 0.02, 0.065), WINDOW, None, (x, -d / 2, h * 0.86)))
    parts.append(add('win', bmesh_box(0.05, 0.02, 0.05), WINDOW, None, (0, -d / 2, h + roof * 0.35)))
    for s in (-1, 1):
        for y in (-d * 0.22, d * 0.22): parts.append(add('win', bmesh_box(0.02, 0.06, 0.07), WINDOW, None, (s * w / 2, y, h * 0.55)))
    return smooth(join(name, parts), 25)
house('house_0', 0.34, 0.42, 0.22, 0.16, WALL[0], ROOF[0])
house('house_1', 0.42, 0.36, 0.34, 0.17, WALL[1], ROOF[2])
house('house_2', 0.3, 0.5, 0.2, 0.18, WALL[2], ROOF[1])
house('house_3', 0.38, 0.4, 0.36, 0.2, WALL[3], ROOF[0])

# ---- windmill ----
smooth(join('mill', [
    smooth(add('tower', lathe([(0, 0), (0.3, 0), (0.29, 0.04), (0.2, 0.78), (0.215, 0.8), (0.215, 0.83), (0, 0.83)], 48), WHITE)),
    smooth(add('cap', lathe([(0.0, 0.83), (0.23, 0.83), (0.23, 0.87), (0.18, 0.99), (0.08, 1.07), (0, 1.09)], 48), ROOF[1])),
    bevel(add('door', bmesh_box(0.13, 0.04, 0.24), WOOD, None, (0, -0.285, 0.12)), 0.008),
    add('win', bmesh_box(0.07, 0.03, 0.09), WINDOW, None, (0, -0.24, 0.5)),
    smooth(add('axle', tube([(0, -0.1, 0.93), (0, -0.34, 0.93)], 0.03, 12), WOOD)),
]), 30)
blades = [smooth(add('hub', lathe([(0, -0.04), (0.05, -0.04), (0.05, 0.04), (0, 0.04)], 20), DARK, None, (0, 0, 0), (math.pi / 2, 0, 0)))]
for k in range(4):
    a = k * math.pi / 2 + 0.3
    arm = add('arm', bmesh_box(0.03, 0.025, 0.72), WOOD); arm.data.transform(Matrix.Translation((0, 0, 0.36))); arm.rotation_euler = (0, a, 0)
    cloth = add('cloth', bmesh_box(0.16, 0.008, 0.52), SAIL); cloth.data.transform(Matrix.Translation((0.085, 0, 0.44))); cloth.rotation_euler = (0, a, 0)
    blades += [arm, cloth]
    for j in range(5):
        bar = add('bar', bmesh_box(0.17, 0.016, 0.012), WOOD); bar.data.transform(Matrix.Translation((0.085, -0.004, 0.2 + j * 0.12))); bar.rotation_euler = (0, a, 0)
        blades.append(bar)
join('mill_sails', blades)

# ---- trees (their origin is at the ground) ----
def blob(r, seed, squash=1.0, sub=2, rough=0.22):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    for v in bm.verts:
        n = noise.fractal(v.co * (1.6 / r) + Vector((seed, 0, 0)), 1.0, 2.0, 3)
        v.co *= 1 + rough * n
        v.co.z *= squash
    return bm
def pine(name, seed, tiers):
    parts = [smooth(add('trunk', lathe([(0, 0), (0.035, 0), (0.02, 0.3), (0, 0.3)], 8), WOOD))]
    r = random.Random(seed)
    for i in range(tiers):
        t = i / tiers
        R0 = 0.2 * (1 - t * 0.72)
        z = 0.14 + i * 0.125
        bm = lathe([(0.0, z + 0.22), (R0 * 0.42, z + 0.1), (R0, z - 0.02), (R0 * 0.75, z + 0.01), (0, z + 0.05)], 14)
        for v in bm.verts:
            if v.co.xy.length > R0 * 0.6:
                k = 1 + r.uniform(-0.2, 0.2)
                v.co.x *= k; v.co.y *= k; v.co.z += r.uniform(-0.03, 0.015)
        parts.append(smooth(add('tier', bm, PINE), 70))
    return join(name, parts)
pine('tree_0', 1, 5)
pine('tree_1', 2, 4)
parts = [smooth(add('trunk', lathe([(0, 0), (0.035, 0), (0.025, 0.25), (0, 0.25)], 8), WOOD))]
for (x, y, z, r, s) in ((0, 0, 0.36, 0.17, 1), (0.1, 0.03, 0.3, 0.12, 2), (-0.09, 0.05, 0.31, 0.12, 3), (0.0, -0.09, 0.32, 0.12, 4), (0.03, 0.04, 0.46, 0.11, 5)):
    parts.append(smooth(add('leaf', blob(r, s * 3.1, 0.9), LEAF, None, (x, y, z)), 80))
join('tree_2', parts)
parts = [smooth(add('trunk', lathe([(0, 0), (0.02, 0), (0.015, 0.12), (0, 0.12)], 8), WOOD)), smooth(add('leaf', blob(0.1, 7.7, 3.0, 3, 0.16), CYPRESS, None, (0, 0, 0.37)), 80)]
join('tree_3', parts)

# ---- rocks ----
for k in range(3):
    o = add(f'rock_{k}', blob(0.2, 20 + k * 5, 0.7, 3, 0.55), STONE)
    m = o.modifiers.new('d', 'DECIMATE'); m.ratio = 0.28
    apply(o)

# ---- boats: the hull is a lofted half-ellipse ----
def hull(L, W, H, mat):
    bm = bmesh.new()
    rows = []
    for i in range(17):
        t = i / 16
        x = -L / 2 + L * t
        half = W / 2 * (math.sin(math.pi * min(1, 0.22 + t * 0.78)) ** 0.7)
        lift = 0.25 * H * (2 * t - 1) ** 2 + 0.25 * H * max(0, t - 0.6)
        row = []
        for j in range(13):
            a = math.pi * j / 12
            row.append(bm.verts.new((x, -half * math.cos(a), lift + H * (1 - math.sin(a) ** 0.8))))
        rows.append(row)
    for a, b in zip(rows, rows[1:]):
        for j in range(12): bm.faces.new((a[j], b[j], b[j + 1], a[j + 1]))
    bm.faces.new(rows[0])
    for a, b in zip(rows, rows[1:]): pass
    o = add('hull', bm, mat)
    s = o.modifiers.new('s', 'SOLIDIFY'); s.thickness = 0.02; s.offset = 1
    return smooth(o, 50)
def sail(points, belly):
    bm = bmesh.new()
    n = 8
    a, b, c = (Vector(p) for p in points)
    rows = []
    for i in range(n + 1):
        u = i / n
        row = []
        for j in range(n + 1):
            v = j / n
            p = a * (1 - u) + (b * (1 - v) + c * v) * u
            p = p + Vector((0, belly * math.sin(math.pi * u) * math.sin(math.pi * max(0.05, v)), 0))
            row.append(bm.verts.new(p))
        rows.append(row)
    for r0, r1 in zip(rows, rows[1:]):
        for j in range(n): bm.faces.new((r0[j], r0[j + 1], r1[j + 1], r1[j]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    return bm
join('sailboat', [
    hull(0.9, 0.28, 0.16, HULL), bevel(add('deck', bmesh_box(0.62, 0.17, 0.015), WOOD, None, (-0.02, 0, 0.12)), 0.004),
    smooth(add('mast', tube([(0.06, 0, 0.1), (0.06, 0, 1.12)], 0.011, 8), WOOD)), smooth(add('boom', tube([(0.06, 0, 0.26), (-0.4, 0, 0.25)], 0.008, 8), WOOD)),
    smooth(add('main', sail([(0.05, 0, 1.08), (0.05, 0, 0.28), (-0.4, 0, 0.27)], 0.07), SAIL), 80),
    smooth(add('jib', sail([(0.07, 0, 0.98), (0.44, 0, 0.2), (0.09, 0, 0.24)], 0.06), SAIL), 80)])
join('rowboat', [hull(0.36, 0.15, 0.08, RED), add('seat', bmesh_box(0.03, 0.12, 0.01), WOOD, None, (0, 0, 0.06)), add('seat', bmesh_box(0.03, 0.12, 0.01), WOOD, None, (-0.09, 0, 0.06))])

# ---- pier ----
parts = []
for i in range(15):
    parts.append(bevel(add('plank', bmesh_box(0.07, 0.26, 0.02), WOOD, None, (i * 0.078, 0, 0.13 + rng.uniform(-0.004, 0.004)), (0, 0, rng.uniform(-0.03, 0.03))), 0.003))
for i in range(5):
    for y in (-0.12, 0.12): parts.append(smooth(add('pile', tube([(i * 0.27, y, -0.7), (i * 0.27, y, 0.2)], 0.016, 8), WOOD)))
join('pier', parts)

# ---- gull: body and two wings, hinged at the body ----
smooth(add('gull_body', tube([(0.12, 0, 0.0), (0.09, 0, 0.005), (0.04, 0, 0.01), (-0.04, 0, 0.006), (-0.1, 0, 0.0), (-0.14, 0, 0.0)], 0.02, 10, False, [0.004, 0.014, 0.022, 0.02, 0.01, 0.004]), SAIL), 80)
for name, s in (('gull_left', 1), ('gull_right', -1)):
    bm = bmesh.new()
    pts = [(0.05, 0.0), (0.065, 0.1), (0.03, 0.22), (-0.03, 0.3), (-0.02, 0.2), (-0.015, 0.1), (-0.03, 0.0)]
    top = [bm.verts.new((x, s * y, 0.006 * math.sin(y * 12))) for x, y in pts]
    bm.faces.new(top)
    o = add(name, bm, SAIL)
    sm = o.modifiers.new('s', 'SOLIDIFY'); sm.thickness = 0.005

# ---- where things stand ----
place = {'trees': [], 'houses': [], 'rocks': [], 'spots': {}}
three = lambda x, y, z: [round(x, 4), round(z, 4), round(-y, 4)]
LHX, LHY = -2.75, 0.75
MX, MY = 0.55, 2.2
harbour = Vector((3.1, -2.55))
taken = [(LHX, LHY, 0.95), (MX, MY, 0.55)]
free = lambda x, y, r: all((x - a) ** 2 + (y - b) ** 2 > (r + c) ** 2 for a, b, c in taken)
for _ in range(9000):
    if len(place['houses']) >= 26: break
    a, r = rng.uniform(0, 2 * math.pi), 2.75 * math.sqrt(rng.random())
    x, y = harbour.x - 0.9 + r * math.cos(a), harbour.y + 1.0 + r * math.sin(a)
    h = height(x, y)
    if not (0.14 < h < 1.0) or normal(x, y).z < 0.9 or not free(x, y, 0.27): continue
    taken.append((x, y, 0.27))
    to = harbour - Vector((x, y))
    place['houses'].append({'at': three(x, y, min(height(x + dx, y + dy) for dx in (-0.18, 0.18) for dy in (-0.18, 0.18)) - 0.01),
                            'turn': round(math.atan2(to.y, to.x) + math.pi / 2 + rng.uniform(-0.25, 0.25), 3), 'kind': rng.randrange(4), 'size': round(rng.uniform(0.9, 1.12), 3)})
for _ in range(60000):
    if len(place['trees']) >= 1150: break
    x, y = rng.uniform(-6, 6), rng.uniform(-6, 6)
    h = height(x, y)
    n = normal(x, y)
    if h < 0.2 or n.z < 0.8 or not free(x, y, 0.07): continue
    wood = fbm(x * 0.7, y * 0.7, 3, 12.0) + 0.9 * math.exp(-((x - 1.3) ** 2 + (y - 2.6) ** 2) / 3) - (0.55 if math.hypot(x - 2.3, y + 1.6) < 1.9 else 0) - (0.5 if h > 1.6 and x < -1 else 0)
    if wood < rng.uniform(-0.15, 0.45): continue
    taken.append((x, y, 0.075))
    low = h < 0.45
    kind = rng.choices([0, 1, 2, 3], [1, 1, 5, 2] if low else [6, 5, 2, 0.4])[0]
    place['trees'].append({'at': three(x, y, h - 0.02), 'turn': round(rng.uniform(0, 6.28), 3), 'kind': kind, 'size': round(rng.uniform(0.6, 1.15), 3)})
for _ in range(20000):
    if len(place['rocks']) >= 130: break
    x, y = rng.uniform(-7, 7), rng.uniform(-7, 7)
    h = height(x, y)
    near = math.hypot(x + 2.7, y - 0.9) < 2.6
    if not (-0.35 < h < 0.12) or (not near and rng.random() < 0.75): continue
    place['rocks'].append({'at': three(x, y, h), 'turn': round(rng.uniform(0, 6.28), 3), 'kind': rng.randrange(3), 'size': round(rng.uniform(0.35, 1.9 if near else 0.9), 3)})
place['spots'] = {'lighthouse': three(LHX, LHY, height(LHX, LHY) - 0.04), 'mill': three(MX, MY, height(MX, MY) - 0.05), 'harbour': three(harbour.x, harbour.y, 0)}
# The pier starts where the bay's shore meets the water, heading out to sea.
d = harbour.normalized()
s = next(t for t in [i * 0.02 for i in range(60, 400)] if height(d.x * t, d.y * t) < 0.06)
place['spots']['pier'] = {'at': three(d.x * (s - 0.1), d.y * (s - 0.1), 0), 'turn': round(math.atan2(d.y, d.x), 3)}
with open(os.path.join(MODELS, 'island.json'), 'w', newline='\n') as f: json.dump(place, f)
print('PLACED', {k: len(v) for k, v in place.items()}, place['spots'])
export('island.glb')
