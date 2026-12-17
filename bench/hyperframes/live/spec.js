// One description of both benchmark scenes, used unchanged by all three frameworks.
globalThis.BENCH = {
  seconds: 10,
  fps: 30,
  zoom: 1.06, // linear camera zoom over the whole scene
  fade: 0.56, // seconds, ease-out cubic
  move: 0.8, // seconds, ease-out exponential
  enter: { kicker: [0.15, 40], heading: [0.3, 40], lead: [0.55, 40], card0: [0.9, 80], card1: [1.15, 80], card2: [1.4, 80] },
  cards: [
    { title: 'Speed', body: 'Work that used to take minutes now finishes while you watch it happen.', tag: 'Engine' },
    { title: 'Calm', body: 'One timeline for picture and sound, so nothing drifts when a scene changes.', tag: 'Workflow' },
    { title: 'Checks', body: 'Text that clips, overlaps or fades into its background is caught early.', tag: 'Quality' },
  ],
  // Scene "live": every number and bar is a function of time.
  live(t) {
    const clamp = (v) => Math.max(0, Math.min(1, v));
    const out = (p) => 1 - (1 - clamp(p)) ** 3;
    const targets = [180, 240, 205, 310, 270, 360, 330, 420, 390, 470, 440, 520];
    return {
      total: Math.round(out((t - 0.2) / 8) * 128540).toLocaleString('en-US'),
      bars: targets.map((target, i) => {
        const height = target * out((t - 0.5 - i * 0.15) / 3) * (1 + 0.04 * Math.sin(t * 3 + i));
        return { height: Math.round(height * 10) / 10, label: Math.round(height) };
      }),
      progress: Math.round(clamp(t / 10) * 100000) / 1000,
    };
  },
};
