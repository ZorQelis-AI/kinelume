"""The twenty models of models.mjs as Sculta scripts. Sculta counts z upwards; sizes and segments are the same."""
import math

def _many(points): return "[" + ", ".join(f"({x:g},{y:g},{z:g})" for x, y, z in points) + "]"

def scripts():
    chain = "p = box(12, 8, 1)\n" + "\n".join(f"  | cut(cyl(0.2, 2, at=({-5.5 + 1.2 * (i % 10):g}, {-3 + 2 * (i // 10):g}, 0)))" for i in range(40))
    bosses = "p = box(10, 6, 0.5, z0=0)\n" + "\n".join(f"  | add(cyl(0.3, 1, z0=0.25, at=({-4.2 + 1.2 * (i % 8):g}, {-2 + 2 * (i // 8):g}, 0)))" for i in range(24))
    row = "p = box(10, 6, 0.5)\n" + "\n".join(f"  | cut(cyl(0.12, 1, at=({-4.5 + 0.3 * i:g}, {-1.2 if i % 2 else 1.2}, 0)))" for i in range(30))
    from pathlib import Path
    import re
    mill = re.search(r"const MILL = \[(.*?)\];", Path(__file__).with_name("models.mjs").read_text(encoding="utf8"), re.S)[1]
    mill = "p = box(10, 6, 2, z0=0)\n" + "\n".join(
        f"  | cut(box(0.25, 4, 1, at=({x}, {y}, 1.8)))" if kind == "slot" else f"  | cut(cyl(0.2, 3, at=({x}, {y}, 1)))"
        for kind, x, y in re.findall(r"\['(\w+)', ([-\d.]+), ([-\d.]+)\]", mill))
    join = 2.02 - math.sqrt(0.38 ** 2 - 0.2 ** 2)
    return {
        "flange_plate": "p = box(4, 2, 0.4) | cut(cyl(0.5, 1)) | cut(cyl(0.25, 1), at=" + _many([(1.4, .5, 0), (-1.4, .5, 0), (1.4, -.5, 0), (-1.4, -.5, 0)]) + ")",
        "l_bracket": "p = box(2, 1, 0.4, at=(0,0,-0.8)) | add(box(0.4, 1, 2, at=(-0.8,0,0))) | cut(cyl(0.25, 1, at=(0.4,0,-0.8))) | cut(cyl(0.25, 1, axis=x, at=(-0.8,0,0.4)))",
        "pipe_tee": "p = cyl(0.6, 4, segs=28, axis=x) | add(cyl(0.5, 2, segs=28, z0=0)) | cut(cyl(0.4, 4.4, segs=28, axis=x)) | cut(cyl(0.32, 2.4, segs=28, z0=0))",
        "slotted_block": "p = box(3, 2, 1.2) | cut(box(3.4, 1, 0.7, at=(0,0,0.45))) | cut(cyl(0.25, 2.6, axis=y, at=(0,0,-0.2)))",
        "stepped_shaft": "p = revolve([(0.9,0),(0.9,0.4),(0.5,0.4),(0.5,1.6),(0.75,1.6),(0.75,2.2),(0.4,2.2),(0.4,3.2),(0.25,3.2),(0.25,3.6)], segs=32)",
        "table_frame": "p = box(2.4, 1.4, 0.12, z0=0.88) | add(box(0.12, 0.12, 0.88, z0=0), at=" + _many([(1.04 * x, .54 * y, 0) for x in (-1, 1) for y in (-1, 1)]) + ")",
        "beveled_enclosure": "p = box(2.4, 1.6, 1, z0=0) | bevel(vertical, 0.15, 3) | shell(0.15)",
        "hex_nut": "p = cyl(1, 0.8, segs=6) | bevel(outer_rim, 0.1, 1) | cut(cyl(0.5, 1.2))",
        "subdiv_mug": "p = cyl(0.6, 1.4, z0=0) | add(arc_tube(center=(0.55,0,0.7), rx=0.42, rz=0.35, start=-90, end=90, r=0.08)) | cut(cyl(0.48, 1.4, z0=0.14))",
        "pedestal_bowl": "p = revolve([(0.55,0),(0.55,0.15),(0.22,0.15),(0.22,0.6),(0.35,0.6),(1,1.3),(0.9,1.3),(0.3,0.7)], segs=48)",
        "arched_bridge": "p = box(4, 1.2, 1.6, z0=0) | bevel(top_rim, 0.1, 2) | cut(cyl(1.1, 2, segs=48, axis=y))",
        "chess_pawn": f"p = revolve([(0.65,0),(0.65,0.2),(0.55,0.2),(0.28,0.7),(0.2,1.4),(0.36,1.4),(0.36,1.55),(0.2,1.55),(0.2,{join:.6f}),(0.3,1.79),(0.36,1.9),(0.38,2.02),(0.35,2.17),(0.27,2.29),(0.14,2.37),(0,2.4)], segs=32)",
        "chain40_holes": chain,
        "plate20_batch": "p = box(10, 6, 0.5) | cut(cyl(0.15, 1), at=[(-4.5 + i%10, -1.5 + 3*floor(i/10), 0) for i in range(20)])",
        "plate100_batch": "p = box(10, 10, 0.5) | cut(cyl(0.15, 1), at=[(-4.5 + i%10, -4.5 + floor(i/10), 0) for i in range(100)])",
        "flange72_batch": "f = cyl(5, 1, segs=96) | cut(cyl(2, 2, segs=64)) | cut(cyl(0.2, 2), at=[(3.5*cos(2*pi*i/24), 3.5*sin(2*pi*i/24), 0) for i in range(24)]) | cut(cyl(0.12, 2), at=[(4.4*cos(2*pi*i/48), 4.4*sin(2*pi*i/48), 0) for i in range(48)])",
        "mill_slots_bores": mill,
        "seq24_bosses_union": bosses,
        "seq30_holes": row,
        "bracket_agent": """b = box(120, 80, 6, z0=0) | add(box(6, 80, 60, z0=0, at=(-57,0,0))) | cut(box(60, 40, 3.5, z0=3, at=(15,0,0)))
  | cut(cyl(3.2, 20), at=[(-35 + 25*(i%4), -28 + 56*floor(i/4), 3) for i in range(8)])
  | cut(cyl(4, 20, axis=x), at=[(-57, -25 + 25*(i%3), 15 + 25*floor(i/3)) for i in range(6)])
  | cut(box(30, 8, 20, at=(15,0,3)))
  | cut(cyl(2.5, 20), at=[(5 + 5*i, 30, 3) for i in range(6)])
  | cut(cyl(2.5, 20), at=[(5 + 5*i, -30, 3) for i in range(6)])""",
    }
