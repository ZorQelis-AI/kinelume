"""The twenty models in Blender: blender --background --factory-startup --python in_blender.py -- <folder> <name|all>
Booleans use the Manifold solver, Blender's fastest. Prints how long each model took inside the running program."""
import math, re, sys, time
from pathlib import Path
import bpy, bmesh
from mathutils import Matrix

folder, which = sys.argv[sys.argv.index("--") + 1:][:2]
R = Matrix.Rotation

def clear(): bpy.ops.wm.read_factory_settings(use_empty=True)
def place(bm, name="m"):
    mesh = bpy.data.meshes.new(name); bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); bm.to_mesh(mesh); bm.free()
    obj = bpy.data.objects.new(name, mesh); bpy.context.collection.objects.link(obj); return obj
def box(x, y, z, at=(0, 0, 0)):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation(at) @ Matrix.Diagonal((x, y, z, 1))); return place(bm)
def cyl(r, h, n=32, at=(0, 0, 0), axis="z"):
    turn = {"z": Matrix(), "x": R(math.pi / 2, 4, "Y"), "y": R(math.pi / 2, 4, "X")}[axis]
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=n, radius1=r, radius2=r, depth=h, matrix=Matrix.Translation(at) @ turn); return place(bm)
def lathe(profile, n):
    """`profile` runs from the axis back to the axis."""
    bm = bmesh.new(); rings = [[bm.verts.new((0, 0, z))] if r == 0 else [bm.verts.new((r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n), z)) for k in range(n)] for r, z in profile]
    for a, b in zip(rings, rings[1:]):
        for k in range(n):
            corners = [a[k % len(a)], a[(k + 1) % len(a)], b[(k + 1) % len(b)], b[k % len(b)]]; bm.faces.new(list(dict.fromkeys(corners)))
    return place(bm)
def tool(op, base, *others):
    """One boolean for all the others: they are joined first when there are many, as a person who knows Blender would."""
    if len(others) > 1:
        bpy.ops.object.select_all(action="DESELECT")
        for o in others: o.select_set(True)
        bpy.context.view_layer.objects.active = others[0]; bpy.ops.object.join(); others = others[:1]
    m = base.modifiers.new("b", "BOOLEAN"); m.operation = op; m.solver = "MANIFOLD"; m.object = others[0]
    bpy.context.view_layer.objects.active = base; bpy.ops.object.modifier_apply(modifier=m.name); bpy.data.objects.remove(others[0], do_unlink=True); return base
cut = lambda base, *t: tool("DIFFERENCE", base, *t)
add = lambda base, *t: tool("UNION", base, *t)
def bevelled(obj, width, steps, choose):
    bm = bmesh.new(); bm.from_mesh(obj.data); bmesh.ops.bevel(bm, geom=[e for e in bm.edges if choose(*(v.co for v in e.verts))], offset=width, offset_type="OFFSET", segments=steps, profile=0.5, affect="EDGES"); bm.to_mesh(obj.data); bm.free(); return obj
upright = lambda a, b: abs(a.z - b.z) > 0.5

def enclosure(): return cut(bevelled(box(2.4, 1.6, 1, (0, 0, .5)), .15, 3, upright), bevelled(box(2.1, 1.3, 1, (0, 0, .65)), .08, 3, upright))
def nut():
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=1, radius2=1, depth=.8, matrix=R(math.pi / 6, 4, "Z")); return cut(bevelled(place(bm), .1, 1, lambda a, b: abs(a.z - b.z) < 1e-4), cyl(.5, 1.2))
def mug():
    bm = bmesh.new(); rings = []
    for i in range(17):
        t = -math.pi / 2 + math.pi * i / 16; cx, cz = .55 + .42 * math.cos(t), .7 + .35 * math.sin(t); tx, tz = -.42 * math.sin(t), .35 * math.cos(t); l = math.hypot(tx, tz); nx, nz = tz / l, -tx / l
        rings.append([bm.verts.new((cx + nx * .08 * math.cos(a), .08 * math.sin(a), cz + nz * .08 * math.cos(a))) for a in (2 * math.pi * j / 12 for j in range(12))])
    for p, q in zip(rings, rings[1:]):
        for j in range(12): bm.faces.new((p[j], q[j], q[(j + 1) % 12], p[(j + 1) % 12]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1]); return cut(add(cyl(.6, 1.4, at=(0, 0, .7)), place(bm)), cyl(.48, 1.4, at=(0, 0, .84)))
def chain(base, op, tools):
    for t in tools: base = op(base, t())
    return base
def mill():
    text = re.search(r"const MILL = \[(.*?)\];", (Path(__file__).parent / "models.mjs").read_text(encoding="utf8"), re.S)[1]
    return chain(box(10, 6, 2, (0, 0, 1)), cut, [(lambda k=k, x=float(x), y=float(y): box(.25, 4, 1, (x, y, 1.8)) if k == "slot" else cyl(.2, 3, at=(x, y, 1))) for k, x, y in re.findall(r"\['(\w+)', ([-\d.]+), ([-\d.]+)\]", text)])
def bracket():
    b = cut(add(box(120, 80, 6, (0, 0, 3)), box(6, 80, 60, (-57, 0, 30))), box(60, 40, 3.5, (15, 0, 4.75)))
    b = cut(b, *[cyl(3.2, 20, at=(-35 + 25 * (i % 4), -28 + 56 * (i // 4), 3)) for i in range(8)]); b = cut(b, *[cyl(4, 20, at=(-57, -25 + 25 * (i % 3), 15 + 25 * (i // 3)), axis="x") for i in range(6)])
    return cut(cut(cut(b, box(30, 8, 20, (15, 0, 3))), *[cyl(2.5, 20, at=(5 + 5 * i, 30, 3)) for i in range(6)]), *[cyl(2.5, 20, at=(5 + 5 * i, -30, 3)) for i in range(6)])
ring = lambda n, r, radius: [cyl(radius, 2, at=(r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), 0)) for i in range(n)]
J = 2.02 - math.sqrt(.38 ** 2 - .2 ** 2)
MODELS = {
    "flange_plate": lambda: cut(box(4, 2, .4), cyl(.5, 1), *[cyl(.25, 1, at=(x, y, 0)) for x in (-1.4, 1.4) for y in (-.5, .5)]),
    "l_bracket": lambda: cut(add(box(2, 1, .4, (0, 0, -.8)), box(.4, 1, 2, (-.8, 0, 0))), cyl(.25, 1, at=(.4, 0, -.8)), cyl(.25, 1, at=(-.8, 0, .4), axis="x")),
    "pipe_tee": lambda: cut(cut(add(cyl(.6, 4, 28, axis="x"), cyl(.5, 2, 28, (0, 0, 1))), cyl(.4, 4.4, 28, axis="x")), cyl(.32, 2.4, 28, (0, 0, 1.2))),
    "slotted_block": lambda: cut(box(3, 2, 1.2), box(3.4, 1, .7, (0, 0, .45)), cyl(.25, 2.6, at=(0, 0, -.2), axis="y")),
    "stepped_shaft": lambda: lathe([(0, 0), (.9, 0), (.9, .4), (.5, .4), (.5, 1.6), (.75, 1.6), (.75, 2.2), (.4, 2.2), (.4, 3.2), (.25, 3.2), (.25, 3.6), (0, 3.6)], 32),
    "table_frame": lambda: add(box(2.4, 1.4, .12, (0, 0, .94)), *[box(.12, .12, .88, (1.04 * x, .54 * y, .44)) for x in (-1, 1) for y in (-1, 1)]),
    "beveled_enclosure": enclosure, "hex_nut": nut, "subdiv_mug": mug,
    "pedestal_bowl": lambda: lathe([(0, 0), (.55, 0), (.55, .15), (.22, .15), (.22, .6), (.35, .6), (1, 1.3), (.9, 1.3), (.3, .7), (0, .7)], 48),
    "arched_bridge": lambda: cut(bevelled(box(4, 1.2, 1.6, (0, 0, .8)), .1, 2, lambda a, b: a.z > 1.5 and b.z > 1.5), cyl(1.1, 2, 48, axis="y")),
    "chess_pawn": lambda: lathe([(0, 0), (.65, 0), (.65, .2), (.55, .2), (.28, .7), (.2, 1.4), (.36, 1.4), (.36, 1.55), (.2, 1.55), (.2, J), (.3, 1.79), (.36, 1.9), (.38, 2.02), (.35, 2.17), (.27, 2.29), (.14, 2.37), (0, 2.4)], 32),
    "chain40_holes": lambda: chain(box(12, 8, 1), cut, [(lambda i=i: cyl(.2, 2, at=(-5.5 + 1.2 * (i % 10), -3 + 2 * (i // 10), 0))) for i in range(40)]),
    "plate20_batch": lambda: cut(box(10, 6, .5), *[cyl(.15, 1, at=(-4.5 + i % 10, -1.5 + 3 * (i // 10), 0)) for i in range(20)]),
    "plate100_batch": lambda: cut(box(10, 10, .5), *[cyl(.15, 1, at=(-4.5 + i % 10, -4.5 + i // 10, 0)) for i in range(100)]),
    "flange72_batch": lambda: cut(cut(cut(cyl(5, 1, 96), cyl(2, 2, 64)), *ring(24, 3.5, .2)), *ring(48, 4.4, .12)),
    "mill_slots_bores": mill,
    "seq24_bosses_union": lambda: chain(box(10, 6, .5, (0, 0, .25)), add, [(lambda i=i: cyl(.3, 1, at=(-4.2 + 1.2 * (i % 8), -2 + 2 * (i // 8), .75))) for i in range(24)]),
    "seq30_holes": lambda: chain(box(10, 6, .5), cut, [(lambda i=i: cyl(.12, 1, at=(-4.5 + .3 * i, -1.2 if i % 2 else 1.2, 0))) for i in range(30)]),
    "bracket_agent": bracket,
}
for name in MODELS if which == "all" else [which]:
    best = 1e9
    for _ in range(3 if which == "all" else 1):
        clear(); begun = time.perf_counter(); MODELS[name]()
        bpy.ops.export_scene.gltf(filepath=str(Path(folder) / f"{name}.glb"), export_format="GLB", export_yup=False)
        best = min(best, (time.perf_counter() - begun) * 1000)
    print(f"INSIDE {name} {best:.2f}", flush=True)
