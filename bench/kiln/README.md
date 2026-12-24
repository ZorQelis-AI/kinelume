# Kiln, Sculta and headless Blender

Twenty models, the same sizes and the same number of segments: Sculta's twelve benchmark tasks and its eight tests of booleans ([github.com/wrong-nebula/sculta](https://github.com/wrong-nebula/sculta)), written again for each tool.

| File | |
|---|---|
| `models.mjs` | the models in Kiln, `in_node.mjs` runs them |
| `sculta.py` | the same as Sculta scripts |
| `in_blender.py` | the same in Blender, with its Manifold solver and tools joined before they cut |
| `run.py` | runs all three in turn and measures every file with the same code |
| `results.json` | the last run |

```powershell
pnpm run build
```

```powershell
python bench/kiln/run.py --sculta C:\path\to\sculta.exe --blender "C:\Program Files\Blender Foundation\Blender 5.1\blender.exe" --rounds 7
```

It needs Python with numpy. Memory is read on Windows only. Give it a quiet computer: a second heavy program changes every number here.

What it does not say: the models are small mechanical parts and were chosen by Sculta's author, not by us; they say nothing about soft shapes, characters or materials. The scripts were written by one person who knows Kiln best.
