# Films for social media

Four short films about KineLume, and two stories, made with it.

| Film | |
|---|---|
| [lighthouse](lighthouse) (34 s, 16:9 and 9:16) | "This lighthouse is a text file." Built one Kiln call at a time, then lit |
| [hundred](hundred) (32 s, 16:9 and 9:16) | "This is one video." One template and a list become 100 films, and all of them play on one wall. The music does the same: one little tune, then every city plays it on an instrument of its own, then all at once. They are real: `make.mjs` renders the 100 with one command and puts their frames on the screens. The sunrise times are worked out from where the cities are (`cities.mjs`) |
| [marbles](marbles) (30 s, 9:16) | "This song is a text file." Marbles fall through tuned bars and play a canon. `tune.ts` is read by the picture and by the sound (`score.ts`), so they cannot drift apart |
| [race](race) (20 s, 9:16) | "This video is 20 seconds long." It shows its own 600 frames, each at the moment it was rendered: `make.mjs` measures a real render, then makes the film again with what it saw. The music climbs one step for each second of film that was finished, at the measured moments |
| [last-letter](last-letter) (55 s, 16:9) | "The Last Letter". An animated short in ink and paint: a postal robot walks his route through a year with one letter left in his bag. Everything in it is a Kiln model; `story.ts` lists his footfalls, which move his feet and are heard in the sound |
| [twice-fired](twice-fired) (113 s, 16:9) | "Twice Fired". A clay figure, itself a small kiln, carries the last fire up a mountain. A character on a skeleton that lights the world from inside, a pillar that bursts in slow motion, a banner in the wind, fire, ash, mist and snow, a score for cello and kalimba, and a narrator. `story.ts` is its clock |

```powershell
node bin/kinelume.mjs render films/hundred --motion-blur 8 --props '{"vertical":true}' -o films/hundred/out/hundred-9x16.mp4
```

The numbers on screen were measured on one PC (i5-14400F, RTX 5060 Ti, Windows 11). On another machine, run `films/race/make.mjs` and `films/hundred/make.mjs` again before you quote them.
