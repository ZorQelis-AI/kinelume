# KineLume's brand

A K made of a bar and two rays: light meets the bar at one point and leaves it as two beams. The upper one is lit.

| File | Use |
|---|---|
| `svg/kinelume-wordmark.svg`, `-reversed` | The name with the mark as its K. The first choice wherever there is room |
| `svg/kinelume-lockup.svg`, `-reversed` | The mark beside the full name, where the K must be read as a letter |
| `svg/kinelume-mark.svg`, `-reversed`, `-mono` | The mark alone; `mono` takes the text colour |
| `svg/kinelume-icon.svg`, `svg/favicon.svg` | App icon and browser tab (which follows light and dark) |
| `images/` | The README's pictures, covers and social cards, each a frame drawn by KineLume |

`-reversed` is for dark grounds. Leave a quarter of the mark's height free around it. Do not turn, outline or recolour it.

| Colour | | For |
|---|---|---|
| Ink | `#14171c` | text, the mark, dark grounds |
| Porcelain | `#f3f1ec` | light grounds, the mark on dark |
| Flare | `#ff5a2b` | light and heat: one thing at a time. As small text on porcelain use Ember `#c23a0f` |
| Slate | `#5a606b` | supporting text |

Type: Space Grotesk Bold for names and headlines, Inter for reading. Both are bundled (OFL).

Everything comes from `mark.ts`. After a change there:

```powershell
node --import tsx brand/build.ts
```

```powershell
node brand/images/make.mjs
```

The licence of the code does not cover the name and the mark (section 6 of Apache 2.0).
