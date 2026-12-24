"""KineLume, Remotion and HyperFrames on the same two scenes, in 1080p and in 4K: one run at a time, in a rotating order.

    python bench/duel.py <rounds> [folder with the installed rivals: remotion/, hyperframes/, kinelume/]

Each rival runs with the two settings that were fastest for it in `run.py sweep`; the README has the better one. Needs
`pnpm install` in bench/remotion and bench/hyperframes. Do not touch src/ meanwhile: the command line then runs the
TypeScript sources, which start slower. Memory and processor time come from measure.py (Windows).
"""
import json, os, statistics, subprocess, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
RIVALS = Path(sys.argv[2]).resolve() if len(sys.argv) > 2 else HERE
os.environ.update(HYPERFRAMES_NO_TELEMETRY="1", DO_NOT_TRACK="1")
OUT = RIVALS / "out"; OUT.mkdir(exist_ok=True)

def kinelume(scene, out, large): return ["node", str(HERE.parent / "bin/kinelume.mjs"), "render", str(HERE / "kinelume" / f"{scene}.tsx"), "-o", out, "--no-cache", *(["--size", "4k"] if large else [])], HERE
def remotion(*more): return lambda scene, out, large: (["node", "node_modules/@remotion/cli/remotion-cli.js", "render", "src/index.tsx", scene, out, "--muted", *more, *(["--scale=2"] if large else [])], RIVALS / "remotion")
def hyperframes(*more): return lambda scene, out, large: (["node", "node_modules/hyperframes/dist/cli.js", "render", scene, "-o", out, *more, *(["--resolution", "4k"] if large else [])], RIVALS / "hyperframes")
TOOLS = {"kinelume": kinelume, "remotion gpu+hwencode": remotion("--gl=angle", "--hardware-acceleration=if-possible"), "remotion default": remotion(),
         "hyperframes gpu+workers8": hyperframes("--browser-gpu", "--workers", "8"), "hyperframes gpu+hwencode": hyperframes("--browser-gpu", "--gpu")}

plan = [(tool, scene, large) for large in (False, True) for scene in ("cards", "live") for tool in TOOLS]
seen, rounds = {}, int(sys.argv[1])
for r in range(rounds):
    k = (r * 7) % len(plan)
    for tool, scene, large in plan[k:] + plan[:k]:
        out = OUT / f"{tool.replace(' ', '-')}-{scene}-{'4k' if large else '1080p'}.mp4"; out.unlink(missing_ok=True)
        cmd, cwd = TOOLS[tool](scene, str(out), large)
        done = subprocess.run([sys.executable, str(HERE / "measure.py"), json.dumps({"cmd": cmd, "cwd": str(cwd)})], capture_output=True, text=True)
        res = json.loads(done.stdout.strip().splitlines()[-1])
        facts = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=width,nb_frames", "-of", "csv=p=0", str(out)], capture_output=True, text=True).stdout.strip().split(",")
        ok = res["exit"] == 0 and facts[:2] == ["3840" if large else "1920", "300"]
        if ok: seen.setdefault((large, scene, tool), []).append((res["wall"], res["cpu"], res["peak_mb"], out.stat().st_size / 2**20))
        print(r + 1, "4K" if large else "1080p", scene, tool, "ok" if ok else f"FAIL {facts} " + res.get("log", "")[-300:], res["wall"], res["cpu"], res["peak_mb"], flush=True)

print("\nsize   scene  tool                         best   median  cpu(med)   mem(med)     file")
for (large, scene, tool), v in sorted(seen.items(), key=lambda kv: (kv[0][0], kv[0][1], statistics.median(x[0] for x in kv[1]))):
    wall, cpu, mem, size = (statistics.median(x[i] for x in v) for i in range(4))
    print(f"{'4K' if large else '1080p':6} {scene:6} {tool:26} {min(x[0] for x in v):6.1f}s {wall:7.1f}s {cpu:8.1f}s {mem:8.0f}MB {size:6.1f}MB  n={len(v)}")
