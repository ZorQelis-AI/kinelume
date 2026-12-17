"""Benchmark KineLume, Remotion and HyperFrames on the same two scenes.

  python run.py sweep             every configuration once, to find each tool's best
  python run.py final [repeats]   default and best configurations, repeated

Needs NODE (path to node.exe, else `node`). BENCH_REMOTION_DIR can point to a short copy of
remotion/ (with shared/ beside it) when the Windows path limit stops Remotion's browser starting.
"""
import json
import os
import statistics
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
NODE = os.environ.get("NODE", "node")
REMOTION = Path(os.environ.get("BENCH_REMOTION_DIR", HERE / "remotion"))
OUT = HERE / "out"
os.environ["HYPERFRAMES_NO_TELEMETRY"] = "1"
os.environ["DO_NOT_TRACK"] = "1"

SCENES = ["cards", "live"]
CONFIGS = {
    "kinelume": {"default": []},
    "remotion": {
        "default": [],
        "concurrency16": ["--concurrency=16"],
        "gpu": ["--gl=angle"],
        "gpu+concurrency16": ["--gl=angle", "--concurrency=16"],
        "gpu+hwencode": ["--gl=angle", "--hardware-acceleration=if-possible"],
    },
    "hyperframes": {
        "default": [],
        "gpu": ["--browser-gpu"],
        "gpu+hwencode": ["--browser-gpu", "--gpu"],
        "gpu+workers8": ["--browser-gpu", "--workers", "8"],
        "gpu+hwencode+workers8": ["--browser-gpu", "--gpu", "--workers", "8"],
        "gpu+hwencode+fastcapture": ["--browser-gpu", "--gpu", "--experimental-fast-capture"],
    },
}


def command(tool, scene, extra, out):
    if tool == "kinelume":
        return [NODE, str(HERE.parent / "bin/kinelume.mjs"), "render", str(HERE / f"kinelume/{scene}.tsx"), "-o", str(out), "--no-cache", *extra], HERE
    if tool == "remotion":
        return [NODE, "node_modules/@remotion/cli/remotion-cli.js", "render", "src/index.tsx", scene, str(out), "--muted", *extra], REMOTION
    return [NODE, "node_modules/hyperframes/dist/cli.js", "render", scene, "-o", str(out), *extra], HERE / "hyperframes"


def measure(tool, scene, config, label):
    out = OUT / f"{label}-{tool}-{scene}-{config}.mp4"
    out.unlink(missing_ok=True)
    cmd, cwd = command(tool, scene, CONFIGS[tool][config], out)
    done = subprocess.run([sys.executable, str(HERE / "measure.py"), json.dumps({"cmd": cmd, "cwd": str(cwd)})], capture_output=True, text=True)
    result = json.loads(done.stdout.strip().splitlines()[-1])
    frames = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=nb_frames", "-of", "csv=p=0", str(out)],
                            capture_output=True, text=True).stdout.strip().split(",")[0]
    ok = result["exit"] == 0 and frames == "300"
    result.update(tool=tool, scene=scene, config=config, label=label, ok=ok, frames=frames,
                  mb=round(out.stat().st_size / 2 ** 20, 1) if out.exists() else None)
    notes = [line.strip() for line in result["log"].splitlines() if "capture ·" in line or "gpu" in line.lower() and "·" in line]
    result["note"] = notes[-1] if notes else ""
    if ok:
        del result["log"]
    with open(OUT / "results.jsonl", "a", encoding="utf-8") as file:
        file.write(json.dumps(result) + "\n")
    print(f"{label:6} {tool:12} {scene:6} {config:26} {'ok ' if ok else 'FAIL'} wall {result['wall']:6.1f}s cpu {result['cpu']:6.1f}s "
          f"mem {result['peak_mb']:6}MB file {result['mb']}MB {result['note']}", flush=True)
    return result


def rows():
    return [json.loads(line) for line in open(OUT / "results.jsonl", encoding="utf-8")]


def main():
    OUT.mkdir(exist_ok=True)
    mode = sys.argv[1]
    if mode == "sweep":
        (OUT / "results.jsonl").unlink(missing_ok=True)
        for tool in CONFIGS:  # one unrecorded-in-summary run first, so disk and bundle caches are warm
            measure(tool, "cards", "default", "warmup")
        for scene in SCENES:
            for tool, configs in CONFIGS.items():
                for config in configs:
                    measure(tool, scene, config, "sweep")
        return
    repeats = int(sys.argv[2]) if len(sys.argv) > 2 else 3
    if mode == "full":
        # Every configuration, several times, in a rotating order: single runs are too noisy to pick a best.
        plan = [(tool, scene, config) for scene in SCENES for tool, configs in CONFIGS.items() for config in configs]
        for i in range(repeats):
            shift = (i * 5) % len(plan)
            for tool, scene, config in plan[shift:] + plan[:shift]:
                measure(tool, scene, config, f"full{i + 1}")
        report("full", plan)
        return
    sweep = [r for r in rows() if r["label"] == "sweep" and r["ok"]]
    plan = []
    for scene in SCENES:
        for tool in CONFIGS:
            best = min((r for r in sweep if r["tool"] == tool and r["scene"] == scene), key=lambda r: r["wall"])
            for config in dict.fromkeys(["default", best["config"]]):
                plan.append((tool, scene, config))
    # Rotate the order each round, so no tool always runs first.
    for i in range(repeats):
        for tool, scene, config in plan[i:] + plan[:i]:
            measure(tool, scene, config, f"run{i + 1}")
    report("run", plan)


def report(prefix, plan):
    print("\nMedians (range) over repeats")
    finals = [r for r in rows() if r["label"].startswith(prefix)]
    for tool, scene, config in plan:
        mine = [r for r in finals if (r["tool"], r["scene"], r["config"]) == (tool, scene, config) and r["ok"]]
        if not mine:
            continue
        walls = [r["wall"] for r in mine]
        print(f"{scene:6} {tool:12} {config:26} wall {statistics.median(walls):6.1f}s ({min(walls):.1f}-{max(walls):.1f}) "
              f"cpu {statistics.median(r['cpu'] for r in mine):6.1f}s mem {statistics.median(r['peak_mb'] for r in mine):6.0f}MB "
              f"file {mine[0]['mb']}MB n={len(mine)}")


main()
