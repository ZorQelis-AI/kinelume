# Shared helpers for building First Light's models in Blender without its window:
#   blender --background --factory-startup --python assets/machine.py
import bpy, bmesh, math, os, random
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = os.path.join(HERE, '..', 'models')

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def material(name, color, metallic=0.0, roughness=0.5, emission=None, strength=0.0, transmission=0.0, ior=1.45, coat=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    rgb = tuple(int(color[i:i + 2], 16) / 255 for i in (1, 3, 5))
    lin = tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb)
    p.inputs['Base Color'].default_value = (*lin, 1)
    p.inputs['Metallic'].default_value = metallic
    p.inputs['Roughness'].default_value = roughness
    p.inputs['IOR'].default_value = ior
    p.inputs['Transmission Weight'].default_value = transmission
    p.inputs['Coat Weight'].default_value = coat
    if emission:
        e = tuple(int(emission[i:i + 2], 16) / 255 for i in (1, 3, 5))
        p.inputs['Emission Color'].default_value = (*e, 1)
        p.inputs['Emission Strength'].default_value = strength
    return m

def add(name, bm_or_mesh, mat=None, parent=None, location=(0, 0, 0), rotation=(0, 0, 0)):
    if isinstance(bm_or_mesh, bmesh.types.BMesh):
        mesh = bpy.data.meshes.new(name)
        bmesh.ops.recalc_face_normals(bm_or_mesh, faces=bm_or_mesh.faces)
        bm_or_mesh.to_mesh(mesh)
        bm_or_mesh.free()
    else:
        mesh = bm_or_mesh
    o = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(o)
    if mat: o.data.materials.append(mat)
    o.location = location
    o.rotation_euler = rotation
    if parent: o.parent = parent
    return o

def empty(name, parent=None, location=(0, 0, 0), rotation=(0, 0, 0)):
    o = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(o)
    o.location = location
    o.rotation_euler = rotation
    if parent: o.parent = parent
    return o

def extrude_loops(outer, holes, depth, name='shape'):
    """A plate with holes: a filled 2D curve, extruded along z and centred on it."""
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions = '2D'
    curve.fill_mode = 'BOTH'
    curve.extrude = depth / 2
    for loop in [outer, *holes]:
        s = curve.splines.new('POLY')
        s.points.add(len(loop) - 1)
        for p, (x, y) in zip(s.points, loop): p.co = (x, y, 0, 1)
        s.use_cyclic_u = True
    o = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(o)
    deps = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(o.evaluated_get(deps))
    bpy.data.objects.remove(o)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.dissolve_limit(bm, angle_limit=0.001, verts=bm.verts, edges=bm.edges)
    bm.to_mesh(mesh)
    bm.free()
    return mesh

def lathe(profile, steps=64, closed=False):
    """Turns [(radius, height), ...] around z."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        if r < 1e-6: rings.append([bm.verts.new((0, 0, z))])
        else: rings.append([bm.verts.new((r * math.cos(2 * math.pi * i / steps), r * math.sin(2 * math.pi * i / steps), z)) for i in range(steps)])
    pairs = list(zip(rings, rings[1:])) + ([(rings[-1], rings[0])] if closed else [])
    for a, b in pairs:
        for i in range(steps):
            j = (i + 1) % steps
            if len(a) == 1 and len(b) == 1: continue
            if len(a) == 1: bm.faces.new((a[0], b[i], b[j]))
            elif len(b) == 1: bm.faces.new((a[i], b[0], a[j]))
            else: bm.faces.new((a[i], b[i], b[j], a[j]))
    return bm

def tube(points, radius, sides=12, closed=False, radii=None):
    """A round wire through `points`, with parallel-transported rings so that it does not twist."""
    bm = bmesh.new()
    pts = [Vector(p) for p in points]
    n = len(pts)
    rings = []
    normal = None
    for i, p in enumerate(pts):
        a = pts[i - 1] if i > 0 or closed else p
        b = pts[(i + 1) % n] if i < n - 1 or closed else p
        t = (b - a).normalized()
        if normal is None:
            normal = t.orthogonal().normalized()
        else:
            normal = (normal - t * normal.dot(t)).normalized()
        side = t.cross(normal)
        r = radii[i] if radii else radius
        rings.append([bm.verts.new(p + (normal * math.cos(2 * math.pi * k / sides) + side * math.sin(2 * math.pi * k / sides)) * r) for k in range(sides)])
    for i in range(n if closed else n - 1):
        a, b = rings[i], rings[(i + 1) % n]
        for k in range(sides): bm.faces.new((a[k], a[(k + 1) % sides], b[(k + 1) % sides], b[k]))
    if not closed:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
    return bm

def bevel(o, width, segments=3, angle=30):
    m = o.modifiers.new('bevel', 'BEVEL')
    m.width = width
    m.segments = segments
    m.limit_method = 'ANGLE'
    m.angle_limit = math.radians(angle)
    m.harden_normals = False
    return o

def smooth(o, angle=32):
    """Smooth faces, sharp edges: flat plates stay flat and bevels catch the light."""
    for p in o.data.polygons: p.use_smooth = True
    w = o.modifiers.new('normals', 'WEIGHTED_NORMAL')
    w.keep_sharp = True
    w.weight = 80
    limit = math.radians(angle)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    for e in bm.edges: e.smooth = len(e.link_faces) == 2 and e.calc_face_angle(0) < limit
    bm.to_mesh(o.data)
    bm.free()
    return o

def boolean(o, cutter, op='DIFFERENCE'):
    m = o.modifiers.new('cut', 'BOOLEAN')
    m.object = cutter
    m.operation = op
    m.solver = 'EXACT'
    apply(o)
    bpy.data.objects.remove(cutter)
    return o

def apply(o):
    deps = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(o.evaluated_get(deps), preserve_all_data_layers=True, depsgraph=deps)
    o.modifiers.clear()
    o.data = mesh
    return o

def join(name, objects, parent=None):
    """One object from several (with their transforms), keeping each material."""
    for o in objects: apply(o)
    bpy.context.view_layer.update()
    # Placement goes into the vertices, so the joined object sits at the origin, unrotated.
    for o in objects:
        o.data.transform(o.matrix_basis)
        o.matrix_basis = Matrix.Identity(4)
    for o in bpy.context.view_layer.objects: o.select_set(False)
    for o in objects: o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    out = bpy.context.view_layer.objects.active
    out.name = name
    if parent: out.parent = parent
    return out

def bmesh_box(x, y, z):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(x, y, z), verts=bm.verts)
    return bm

def circle(r, n=48, x=0, y=0, start=0):
    return [(x + r * math.cos(start + 2 * math.pi * i / n), y + r * math.sin(start + 2 * math.pi * i / n)) for i in range(n)]

def rounded(loop, r, steps=5):
    """Rounds the corners of a closed outline."""
    out = []
    n = len(loop)
    for i in range(n):
        p, a, b = Vector(loop[i]), Vector(loop[i - 1]), Vector(loop[(i + 1) % n])
        u, v = (a - p), (b - p)
        k = min(r, u.length * 0.45, v.length * 0.45)
        s, e = p + u.normalized() * k, p + v.normalized() * k
        for j in range(steps + 1):
            t = j / steps
            q = s * (1 - t) ** 2 + p * 2 * t * (1 - t) + e * t ** 2
            out.append((q.x, q.y))
    return out

def export(file):
    os.makedirs(MODELS, exist_ok=True)
    path = os.path.join(MODELS, file)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_apply=True, export_yup=True, export_animations=False,
                              export_texcoords=False, export_tangents=False, export_attributes=False)
    tris = 0
    deps = bpy.context.evaluated_depsgraph_get()
    for o in bpy.context.view_layer.objects:
        if o.type == 'MESH':
            m = o.evaluated_get(deps).to_mesh()
            m.calc_loop_triangles()
            tris += len(m.loop_triangles)
            o.evaluated_get(deps).to_mesh_clear()
    print(f'EXPORTED {file}: {tris} triangles, {os.path.getsize(path) // 1024} KB')
