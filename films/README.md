# Films for social media

Four short films about KineLume, made with it.

| Film | |
|---|---|
| [lighthouse](lighthouse) (34 s, 16:9 and 9:16) | "This lighthouse is a text file." Built one Kiln call at a time, then lit |
| [hundred](hundred) (32 s, 16:9 and 9:16) | "This is one video." One template and a list become 100 films, and all of them play on one wall. They are real: `make.mjs` renders the 100 with one command and puts their frames on the screens. The sunrise times are worked out from where the cities are (`cities.mjs`) |
| [marbles](marbles) (30 s, 9:16) | "This song is a text file." Marbles fall through tuned bars and play a canon. `tune.ts` is read by the picture and by the sound (`score.ts`), so they cannot drift apart |
| [race](race) (20 s, 9:16) | "This video is 20 seconds long." It shows its own 600 frames, each at the moment it was rendered: `make.mjs` measures a real render, then makes the film again with what it saw |

```powershell
node bin/kinelume.mjs render films/hundred --motion-blur 8 --props '{"vertical":true}' -o films/hundred/out/hundred-9x16.mp4
```

The numbers on screen were measured on one PC (i5-14400F, RTX 5060 Ti, Windows 11). On another machine, run `films/race/make.mjs` and `films/hundred/make.mjs` again before you quote them.
