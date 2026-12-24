"""Kiln, Sculta and headless Blender build the same twenty models; every file they write is measured by the same code.

    python bench/kiln/run.py --sculta path/to/sculta.exe --blender path/to/blender.exe [--rounds 5] [--out results.json]

- start to file: a new process for every model, from the command to the finished .glb (median of the rounds, tools in turn)
- inside: the same work in a program that already runs (best of several; for Sculta its MCP server, eval and export)
- memory: the most a process held (peak working set)
- closed: welded at 1e-6 of the size, every edge is used as often in one direction as in the other (four triangles may meet
  where two holes touch exactly, as in bracket_agent)
"""
import argparse, ctypes, json, os, re, statistics, struct, subprocess, sys, tempfile, time
from ctypes import wintypes
from pathlib import Path
import numpy as np
from sculta import scripts

here = Path(__file__).parent
ap = argparse.ArgumentParser(); ap.add_argument("--sculta"); ap.add_argument("--blender"); ap.add_argument("--rounds", type=int, default=5); ap.add_argument("--blender-rounds", type=int, default=2); ap.add_argument("--out")
args = ap.parse_args(); SCULTA = scripts(); NAMES = list(SCULTA)

class Counters(ctypes.Structure):
    _fields_ = [("cb", wintypes.DWORD), ("faults", wintypes.DWORD)] + [(n, ctypes.c_size_t) for n in ("peak", "now", "a", "b", "c", "d", "e", "f")]
def run(command, text=None):
    """Milliseconds from the command to the end of the process, its peak memory in MB, and what it printed."""
    begun = time.perf_counter()
    p = subprocess.Popen(command, stdin=subprocess.PIPE if text else subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    out = p.communicate(text.encode() if text else None)[0].decode("utf8", "replace"); ms = (time.perf_counter() - begun) * 1000; peak = 0
    if os.name == "nt":
        c = Counters(); c.cb = ctypes.sizeof(c)
        if ctypes.windll.psapi.GetProcessMemoryInfo(wintypes.HANDLE(int(p._handle)), ctypes.byref(c), c.cb): peak = c.peak / 1e6
    if p.returncode: raise RuntimeError(f"{command[:3]} failed: {out[-800:]}")
    return ms, peak, out

def measure(path):
    """Triangles, volume, size and whether the mesh is closed, from the bytes of a .glb."""
    data = path.read_bytes(); n = struct.unpack_from("<I", data, 12)[0]; doc = json.loads(data[20:20 + n]); blob = data[28 + n:]; points, faces, at = [], [], 0
    def read(i):
        a = doc["accessors"][i]; v = doc["bufferViews"][a["bufferView"]]; kind = {5126: "<f4", 5125: "<u4", 5123: "<u2", 5121: "u1"}[a["componentType"]]; k = {"SCALAR": 1, "VEC3": 3}[a["type"]]
        return np.frombuffer(blob, kind, a["count"] * k, v.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(-1, k)
    for m in doc["meshes"]:
        for p in m["primitives"]:
            v = read(p["attributes"]["POSITION"]).astype(float); f = read(p["indices"]).reshape(-1, 3).astype(int) if "indices" in p else np.arange(len(v)).reshape(-1, 3)
            points.append(v); faces.append(f + at); at += len(v)
    p, f = np.concatenate(points), np.concatenate(faces); size = np.ptp(p, axis=0)
    _, first, same = np.unique(np.round(p / (size.max() * 1e-6)).astype(np.int64), axis=0, return_index=True, return_inverse=True); f = same.reshape(-1)[f]; q = p[first]
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 2] != f[:, 0])]
    edges = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]); there = edges[:, 0].astype(np.int64) * len(q) + edges[:, 1]; back = edges[:, 1].astype(np.int64) * len(q) + edges[:, 0]
    closed = np.array_equal(np.sort(there), np.sort(back))
    return {"triangles": len(f), "volume": float(np.einsum("ij,ij->i", q[f[:, 0]], np.cross(q[f[:, 1]], q[f[:, 2]])).sum() / 6), "size": sorted(np.round(size, 4).tolist()), "closed": bool(closed), "bytes": len(data)}

folder = Path(tempfile.mkdtemp(prefix="kiln-bench-")); result = {"machine": "", "tools": {}}
tools = {"kiln": lambda name, out: ["node", str(here / "in_node.mjs"), str(out), name]}
if args.sculta: tools["sculta"] = lambda name, out: [args.sculta, "eval", "--strict", "--out", str(out / f"{name}.glb"), str(out / f"{name}.sculta")]
if args.blender: tools["blender"] = lambda name, out: [args.blender, "--background", "--factory-startup", "--python-exit-code", "1", "--python", str(here / "in_blender.py"), "--", str(out), name]
cold = {t: {n: [] for n in NAMES} for t in tools}; peak = {t: 0 for t in tools}
for t in tools:
    (folder / t).mkdir()
for n, text in SCULTA.items(): (folder / "sculta").mkdir(exist_ok=True); (folder / "sculta" / f"{n}.sculta").write_text(text)
for r in range(args.rounds):
    for n in NAMES:
        for t, command in tools.items():
            if t == "blender" and r >= args.blender_rounds: continue
            ms, mb, _ = run(command(n, folder / t)); cold[t][n].append(ms); peak[t] = max(peak[t], mb)
    print(f"round {r + 1} of {args.rounds}", file=sys.stderr, flush=True)

def inside_sculta():
    server = Path(args.sculta).with_name("sculta-mcp.exe" if os.name == "nt" else "sculta-mcp"); p = subprocess.Popen([str(server), "--root", str(folder)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf8"); k = 0
    def ask(method, params):
        nonlocal k; k += 1; p.stdin.write(json.dumps({"jsonrpc": "2.0", "id": k, "method": method, "params": params}) + "\n"); p.stdin.flush(); return json.loads(p.stdout.readline())
    ask("initialize", {}); out = {}
    for n, text in SCULTA.items():
        best = 1e9
        for _ in range(7):
            ask("tools/call", {"name": "tx", "arguments": {"action": "reset"}}); begun = time.perf_counter(); a = ask("tools/call", {"name": "eval", "arguments": {"code": text, "strict": True}}); b = ask("tools/call", {"name": "export", "arguments": {"path": str(folder / "inside.glb")}}); ms = (time.perf_counter() - begun) * 1000
            if a["result"].get("isError") or b["result"].get("isError"): raise RuntimeError(f"{n}: {a} {b}")
            best = min(best, ms)
        out[n] = best
    p.stdin.close(); p.wait(); return out
printed = lambda text: {m[1]: float(m[2]) for m in re.finditer(r"INSIDE (\w+) ([\d.]+)", text)}
inside = {"kiln": printed(run(tools["kiln"]("all", folder / "kiln"))[2])}
if args.sculta: inside["sculta"] = inside_sculta()
if args.blender: inside["blender"] = printed(run(tools["blender"]("all", folder / "blender"))[2])

for t in tools:
    made = {n: measure(folder / t / f"{n}.glb") for n in NAMES}
    result["tools"][t] = {"cold_ms": {n: statistics.median(v) for n, v in cold[t].items()}, "inside_ms": inside[t], "peak_mb": peak[t], "models": made}
base = result["tools"]["kiln"]["models"]
print(f"{'model':20}" + "".join(f"{t + ' start':>15}{'inside':>9}{'tris':>7}{'closed':>8}{'volume':>12}" for t in tools))
for n in NAMES: print(f"{n:20}" + "".join(f"{d['cold_ms'][n]:15.0f}{d['inside_ms'][n]:9.2f}{d['models'][n]['triangles']:7}{str(d['models'][n]['closed']):>8}{d['models'][n]['volume']:12.4f}" for d in result["tools"].values()))
for t, d in result["tools"].items():
    print(f"{t}: start to file, median model {statistics.median(d['cold_ms'].values()):.0f} ms, all twenty {sum(d['cold_ms'].values()) / 1000:.2f} s; inside, all twenty {sum(d['inside_ms'].values()):.0f} ms, median {statistics.median(d['inside_ms'].values()):.2f}; peak {d['peak_mb']:.0f} MB; closed {sum(m['closed'] for m in d['models'].values())}/20")
if args.out: Path(args.out).write_text(json.dumps(result, indent=1))
