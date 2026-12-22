"""Rounds of every tool on both scenes, one at a time, in a rotating order, so that background load affects all alike.

  python bench/duel.py <rounds> [folder of another KineLume version]

Needs `pnpm install` in bench/remotion and bench/hyperframes. Do not touch src/ meanwhile: the command line then runs the
TypeScript sources, which start slower. Memory and processor time come from measure.py (Windows).
"""
import json, os, statistics, subprocess, sys, time
from pathlib import Path
H = Path(__file__).resolve().parent
os.environ.update(HYPERFRAMES_NO_TELEMETRY="1", DO_NOT_TRACK="1")
(H / "out").mkdir(exist_ok=True)
KL = lambda root: lambda scene, out: (["node", str(Path(root) / "bin" / "kinelume.mjs"), "render", str(H / "kinelume" / f"{scene}.tsx"), "-o", out, "--no-cache"], H)
RM = lambda *x: lambda scene, out: (["node", "node_modules/@remotion/cli/remotion-cli.js", "render", "src/index.tsx", scene, out, "--muted", *x], H / "remotion")
HF = lambda *x: lambda scene, out: (["node", "node_modules/hyperframes/dist/cli.js", "render", scene, "-o", out, *x], H / "hyperframes")
TOOLS = {"kinelume": KL(H.parent), **({"kinelume (other)": KL(sys.argv[2])} if len(sys.argv) > 2 else {}),
         "remotion default": RM(), "remotion gpu+hwencode": RM("--gl=angle", "--hardware-acceleration=if-possible"),
         "hyperframes gpu+hwencode": HF("--browser-gpu", "--gpu"), "hyperframes gpu+workers8": HF("--browser-gpu", "--workers", "8")}
plan = [(t, s) for s in ("cards", "live") for t in TOOLS]
times = {}
for r in range(int(sys.argv[1])):
    k = (r * 5) % len(plan)
    for tool, scene in plan[k:] + plan[:k]:
        out = H / "out" / f"{tool.replace(' ', '-')}-{scene}.mp4"
        out.unlink(missing_ok=True)
        cmd, cwd = TOOLS[tool](scene, str(out))
        start = time.perf_counter()
        spec = json.dumps({"cmd": cmd, "cwd": str(cwd)})
        done = subprocess.run([sys.executable, str(H / "measure.py"), spec], capture_output=True, text=True)
        res = json.loads(done.stdout.strip().splitlines()[-1])
        frames = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=nb_frames", "-of", "csv=p=0", str(out)], capture_output=True, text=True).stdout.strip().split(",")[0]
        ok = res["exit"] == 0 and frames == "300"
        if ok: times.setdefault((scene, tool), []).append((res["wall"], res["cpu"], res["peak_mb"], out.stat().st_size / 2**20))
        print(r + 1, scene, tool, "ok" if ok else "FAIL " + res.get("log", "")[-300:], res["wall"], res["cpu"], res["peak_mb"], flush=True)
print("\nscene  tool                       best   median  cpu(med)  mem(med)  file")
for (scene, tool), v in sorted(times.items(), key=lambda kv: (kv[0][0], statistics.median(x[0] for x in kv[1]))):
    med = [statistics.median(x[i] for x in v) for i in range(4)]
    print(f"{scene:6} {tool:26} {min(x[0] for x in v):5.1f}s {med[0]:6.1f}s {med[1]:7.1f}s {med[2]:7.0f}MB {med[3]:5.1f}MB  n={len(v)}")
