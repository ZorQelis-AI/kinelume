// The KineLume launch film, made with KineLume. 52 seconds, 1920×1080, thirty frames a second.
// Printed-matter direction: paper, ink and one vermilion. The 3D objects are built from code, the music
// and sounds are synthesised, and the numbers on the speed chart are measurements (see README, "Benchmark").
import {
  Backdrop, Group, Instances, Layer, Live, Mesh, Motion, Music, Scene, Scene3D, Sfx,
  Stagger, Words, camera, defineTheme, defineVideo, keys, material, shape, spin, tween,
} from 'kinelume';
import './film.css';

const PAPER = '#efebe2';
const INK = '#0f0f0d';
const RED = '#f23f12';

const theme = defineTheme({
  name: 'print',
  colors: { bg: PAPER, surface: '#fbfaf6', text: INK, muted: '#3b3a34', accent: RED, accent2: INK },
  // No bloom or glow: this is ink on paper. A little grain keeps it from looking like a slide.
  effects: { grain: 0.03, vignette: 0.05, bloom: 0, contrast: 0.02 },
  lighting: 'soft',
  // 120 beats a minute makes one bar exactly two seconds, so scenes begin on bars.
  sound: { bpm: 120, root: 45, tone: 'soft' },
});

/** How hard the music plays, as a fraction of the film: quiet open, a drop as the 3D scene begins, a soft landing. */
const ARC: [number, number][] = [
  [0, 0.15], [0.07, 0.3], [0.115, 0.4], [0.27, 0.55], [0.4, 0.62], [0.43, 1], [0.73, 1], [0.885, 0.85], [0.96, 0.45], [1, 0.2],
];

/** A polygon with rounded corners, as a list of points for `shape.extrude`. */
function rounded(corners: [number, number][], radius: number, steps = 10): [number, number][] {
  const out: [number, number][] = [];
  const n = corners.length;
  const unit = (x: number, y: number): [number, number] => { const l = Math.hypot(x, y); return [x / l, y / l]; };
  for (let i = 0; i < n; i++) {
    const [px, py] = corners[(i + n - 1) % n]!;
    const [cx, cy] = corners[i]!;
    const [nx, ny] = corners[(i + 1) % n]!;
    const a = unit(px - cx, py - cy);
    const b = unit(nx - cx, ny - cy);
    const angle = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1])));
    const reach = radius / Math.tan(angle / 2);
    const bis = unit(a[0] + b[0], a[1] + b[1]);
    const centre: [number, number] = [cx + bis[0] * (radius / Math.sin(angle / 2)), cy + bis[1] * (radius / Math.sin(angle / 2))];
    const from = Math.atan2(cy + a[1] * reach - centre[1], cx + a[0] * reach - centre[0]);
    const to = Math.atan2(cy + b[1] * reach - centre[1], cx + b[0] * reach - centre[0]);
    let sweep = to - from;
    while (sweep > Math.PI) sweep -= Math.PI * 2;
    while (sweep < -Math.PI) sweep += Math.PI * 2;
    for (let s = 0; s <= steps; s++) {
      const t = from + (sweep * s) / steps;
      out.push([centre[0] + Math.cos(t) * radius, centre[1] + Math.sin(t) * radius]);
    }
  }
  return out;
}

/** The mark's play triangle, as a solid. */
const PLAY = rounded([[-0.82, -1.0], [-0.82, 1.0], [1.12, 0]], 0.26);

/** The mark: a disc with a play triangle cut out of it. */
const Mark = ({ size, disc, cut }: { size: number; disc: string; cut: string }) => (
  <svg width={size} height={size} viewBox="0 0 200 200" fill="none">
    <circle cx="100" cy="100" r="100" fill={disc} />
    <path d="M78 56 L78 144 Q78 154 87 149 L148 108 Q156 100 148 92 L87 51 Q78 46 78 56 Z" fill={cut} />
  </svg>
);

/** The edge of the sheet: a caption line top and bottom, the same on every page. */
const Sheet = ({ page, name, red = false }: { page: number; name: string; red?: boolean }) => (
  <Layer className={`fill ${red ? 'on-red' : ''}`}>
    <div className="sheet-top"><span><i className="sq" />KineLume</span><span>Launch film</span><span>{String(page).padStart(2, '0')} / 07</span></div>
    <div className="sheet-bottom"><span>{name}</span><span>Apache-2.0</span></div>
  </Layer>
);

// ---- the typed code window (scene 2) ----
type Seg = [text: string, cls?: string];
const CODE: Seg[][] = [
  [['<', 'tok-dim'], ['Scene', 'tok-tag'], [' id', 'tok-attr'], ['=', 'tok-dim'], ['"launch"', 'tok-str'], ['>', 'tok-dim']],
  [['  <', 'tok-dim'], ['Backdrop', 'tok-tag'], [' type', 'tok-attr'], ['=', 'tok-dim'], ['"gradient"', 'tok-str'], [' />', 'tok-dim']],
  [['  <', 'tok-dim'], ['Motion', 'tok-tag'], [' enter', 'tok-attr'], ['=', 'tok-dim'], ['"rise"', 'tok-str'], ['>', 'tok-dim']],
  [['    KineLume']],
  [['  </', 'tok-dim'], ['Motion', 'tok-tag'], ['>', 'tok-dim']],
  [['  <', 'tok-dim'], ['Sfx', 'tok-tag'], [' sound', 'tok-attr'], ['=', 'tok-dim'], ['"impact"', 'tok-str'], [' />', 'tok-dim']],
  [['</', 'tok-dim'], ['Scene', 'tok-tag'], ['>', 'tok-dim']],
];
const CODE_CHARS = CODE.map((line) => line.map(([t]) => t).join('')).join('\n').length;
const TYPE_FROM = 1.3;
const TYPE_SPEED = 38; // characters a second

/** The code typed so far, with a caret on the line being typed. */
function Typed({ lines, shown, caret }: { lines: Seg[][]; shown: number; caret: boolean }) {
  let left = shown;
  let row = 0;
  let used = 0;
  for (let r = 0; r < lines.length; r++) {
    used += lines[r]!.reduce((n, [t]) => n + t.length, 0) + 1;
    row = r;
    if (shown < used) break;
  }
  return (
    <pre>
      {lines.map((line, r) => {
        const parts = line.map(([text, cls], i) => {
          const part = text.slice(0, Math.max(0, left));
          left -= text.length;
          return part ? <span key={i} className={cls}>{part}</span> : null;
        });
        left -= 1; // the line break
        return <div key={r} style={{ minHeight: '1.55em' }}>{parts}{caret && r === row ? <span className="caret" /> : null}</div>;
      })}
    </pre>
  );
}

// ---- the terminal (scene 6): the kind of report `kinelume check` prints ----
const TERMINAL: { text: string; cls?: string; at: number }[] = [
  { text: '$ kinelume check video.tsx', cls: 't-prompt', at: 0 },
  { text: 'ERROR   contrast     1.1:1, aim for 4.5:1', cls: 't-err', at: 1.1 },
  { text: 'ERROR   text-clipped does not fit its box', cls: 't-err', at: 1.6 },
  { text: 'WARNING safe-area    near the edge', cls: 't-warn', at: 2.1 },
  { text: '        fix: darken what is behind it', cls: 't-dim', at: 2.7 },
  { text: '', at: 3.4 },
  { text: '$ kinelume check video.tsx', cls: 't-prompt', at: 3.8 },
  { text: '0 errors, 0 other findings.', cls: 't-ok', at: 4.8 },
];

export default defineVideo({
  theme,
  render: () => (
    <>
      <Music style="cinematic" arc={ARC} gain={0.85} />

      {/* 1 — Open: a disc, a play triangle, a name */}
      <Scene id="open" duration={6} effects={{ grain: 0.035 }}>
        <Backdrop type="gradient" colors={[PAPER, PAPER, PAPER]} />
        <Scene3D
          camera={camera.orbit({ radius: 14.5, height: 1.2, azimuth: tween(-14, 12, { duration: 6, ease: 'inOutCubic' }), fov: 26, aperture: 0.03, target: [-2.3, -2.05, 0] })}
          samples={6}
          ground={-2.3}
        >
          <Mesh geo={shape.sphere(1.3)} material={material.matte(RED)} position={[0, keys([0, 4.5], [1.5, -1.0, 'outBack']), 0]} />
          <Mesh geo={shape.extrude(PLAY, 0.55)} material={material.matte(INK)} position={[0.25, keys([0, 4.5], [1.8, -1.0, 'outBack']), 1.7]} rotation={[0, keys([0, -140], [2.4, -18, 'outExpo'], [6, 24, 'inOutCubic']), 0]} />
          <Mesh geo={shape.torus(1.95, 0.032)} material={material.matte(INK)} position={[0, -1.0, 0]} rotation={[78, spin(10), 0]} />
          <Mesh geo={shape.box(0.8, 0.8, 0.8, { radius: 0.12 })} material={material.matte('#fbfaf6')} position={[2.2, keys([0, 3], [2.1, -1.9, 'outBack']), 1.2]} rotation={[0, spin(30, 20), 0]} />
        </Scene3D>
        <Sheet page={1} name="Introducing" />
        <Layer className="fill">
          <Motion enter="reveal" at={0.9} duration={0.8} className="label hero-kicker"><i className="sq" />An open framework for programmable video</Motion>
          <div className="hero-copy">
            <Motion id="title" enter="reveal" at={2.35} duration={0.9} animate={{ y: tween(60, 0, { duration: 0.9, ease: 'outExpo' }) }} className="hero-title">KineLume</Motion>
            <Motion enter="rise" at="title.land-0.1" duration={0.6} distance={24} className="hero-sub">Video, written as <span className="mark">code</span>.</Motion>
          </div>
        </Layer>
        <Sfx sound="whoosh" at={0.35} gain={0.45} />
        <Sfx sound="pop" at={1.35} gain={0.6} />
        <Sfx sound="swell" at="title.enter-1.15" gain={0.7} />
        <Sfx sound="boom" at="title.enter+0.35" gain={0.9} />
      </Scene>

      {/* 2 — Describe: the scene is written, not drawn */}
      <Scene id="idea" duration={8} transition={{ type: 'wipe', duration: 0.6 }}>
        <Backdrop type="gradient" colors={[PAPER, PAPER, PAPER]} />
        <Sheet page={2} name="01 — Describe" />
        <Layer className="fill">
          <div className="s2-copy">
            <Motion enter="reveal" at={0.3} duration={0.6} className="label"><i className="sq" />01 — Describe</Motion>
            <Words className="display" text="Write the scene. Not the pixels." at={0.5} step={0.09} enter="rise" style={{ fontSize: 104 }} />
            <Motion enter="fade" at={1.6} className="lede">Typed React gives it structure. HTML and CSS give it a look.</Motion>
          </div>
          <Live enter="rise" at={0.6} duration={0.8} distance={36} className="code">
            {({ time }) => (
              <>
                <div className="code-bar"><i /><i /><i /><span>video.tsx</span></div>
                <Typed lines={CODE} shown={Math.floor(Math.max(0, time - TYPE_FROM) * TYPE_SPEED)} caret={time < TYPE_FROM + CODE_CHARS / TYPE_SPEED || Math.floor(time * 2) % 2 === 0} />
              </>
            )}
          </Live>
          <Motion enter="pop" at={TYPE_FROM + CODE_CHARS / TYPE_SPEED + 0.5} duration={0.5} className="ok">✓ Checked · 0 errors</Motion>
        </Layer>
        <Sfx sound="whoosh" at="idea.start" gain={0.5} />
        {Array.from({ length: Math.floor(CODE_CHARS / 3) }, (_, i) => (
          <Sfx key={i} sound="tick" at={TYPE_FROM + (i * 3) / TYPE_SPEED} gain={0.22} />
        ))}
        <Sfx sound="pop" at={TYPE_FROM + CODE_CHARS / TYPE_SPEED + 0.5} gain={0.7} />
      </Scene>

      {/* 3 — How it works: photograph once, move on the GPU */}
      <Scene id="how" duration={8} transition={{ type: 'push', duration: 0.6 }}>
        <Backdrop type="gradient" colors={[PAPER, PAPER, PAPER]} />
        <Sheet page={3} name="02 — How it works" />
        <Layer className="fill">
          <div className="s3-head">
            <Motion enter="reveal" at={0.3} duration={0.6} className="label" style={{ marginBottom: 30 }}><i className="sq" />02 — How it works</Motion>
            <Words className="display" text="Photograph once. Move on the GPU." at={0.5} step={0.08} enter="rise" style={{ display: 'block', fontSize: 98 }} />
          </div>
          <Motion enter="reveal" at={1.1} duration={0.9} className="rail" />
          <Motion enter="fade" at={2.2} className="dot" animate={{ x: tween(0, 1700, { duration: 4.6, ease: 'inOutCubic' }) }} until={7.4} exit="fade" />
          <div className="cols">
            <Stagger at={1.3} step={0.45}>
              <Motion id="c1" enter="rise" duration={0.7} distance={40} className="col"><div className="no">01</div><h3>Structure</h3><h4>React + TypeScript</h4><p>Scenes, timing and cues, typed so mistakes fail early.</p></Motion>
              <Motion id="c2" enter="rise" duration={0.7} distance={40} className="col"><div className="no">02</div><h3>Look</h3><h4>HTML + CSS</h4><p>Any layout, type or effect the browser can draw.</p></Motion>
              <Motion id="c3" enter="rise" duration={0.7} distance={40} className="col"><div className="no">03</div><h3>Photograph</h3><h4>Once per element</h4><p>Cached by content, so unchanged work never repeats.</p></Motion>
              <Motion id="c4" enter="rise" duration={0.7} distance={40} className="col"><div className="no">04</div><h3>Compose</h3><h4>WebGL + WebCodecs</h4><p>The GPU moves the photographs and encodes the video.</p></Motion>
            </Stagger>
          </div>
          <Motion enter="rise" at={4.8} distance={20} className="label s3-foot">An element that only moves costs almost nothing.</Motion>
        </Layer>
        <Sfx sound="whoosh" at="how.start" gain={0.45} />
        <Sfx sound="click" at="c1.enter+0.15" gain={0.6} />
        <Sfx sound="click" at="c2.enter+0.15" gain={0.6} />
        <Sfx sound="click" at="c3.enter+0.15" gain={0.6} />
        <Sfx sound="click" at="c4.enter+0.15" gain={0.6} />
        <Sfx sound="riser" at="how.end-2.1" gain={0.7} />
        <Sfx sound="swell" at="how.end-1.5" gain={0.6} />
      </Scene>

      {/* 4 — 3D: the drop. Objects are built from code; the tablet shows an HTML page */}
      <Scene id="world" duration={8} transition={{ type: 'wipe', duration: 0.6 }}>
        <Backdrop type="gradient" colors={[PAPER, PAPER, PAPER]} />
        <Layer id="dash" texture size={[640, 480]} className="dash">
          <div className="dash-top"><span>kinelume · timeline</span><span>00:12</span></div>
          <div className="dash-title">Launch film</div>
          <div className="dash-lanes">
            <div className="dash-lane"><b style={{ left: '4%', width: '22%', background: INK }} /><b style={{ left: '32%', width: '30%', background: RED }} /></div>
            <div className="dash-lane"><b style={{ left: '12%', width: '40%', background: RED }} /><b style={{ left: '58%', width: '26%', background: INK }} /></div>
            <div className="dash-lane"><b style={{ left: '0%', width: '64%', background: INK }} /></div>
            <div className="dash-lane"><b style={{ left: '20%', width: '16%', background: RED }} /><b style={{ left: '42%', width: '46%', background: INK }} /></div>
          </div>
        </Layer>
        <Scene3D
          camera={camera.orbit({ radius: 12, height: keys([0, 2.6], [8, 1.0, 'inOutCubic']), azimuth: tween(-30, 20, { duration: 8, ease: 'inOutCubic' }), fov: 30, aperture: 0.05, target: [-1.35, -0.2, 0] })}
          samples={8}
          ground={-1.75}
        >
          <Mesh geo={shape.cylinder(1.5, 0.4, 0.08)} material={material.matte('#fbfaf6')} position={[1.5, -1.55, 0]} />
          <Group position={[1.5, keys([0, 3], [1.2, -0.1, 'outExpo']), 0]} scale={1.15} rotation={[0, keys([0, -70], [1.4, -22, 'outExpo'], [8, 26, 'inOutCubic']), 0]}>
            <Mesh geo={shape.extrude(PLAY, 0.6)} material={material.matte(INK)} position={[0.12, 0, 0]} />
          </Group>
          <Mesh geo={shape.torus(2.1, 0.035)} material={material.matte(RED)} position={[1.5, -0.1, 0]} rotation={[78, spin(14), 0]} />
          <Instances geo={shape.box(0.13, 0.13, 0.13, { radius: 0.02 })} material={material.matte(INK)} count={48} layout="ring" spacing={2.2} wave={0.18} position={[1.5, -1.55, 0]} rotation={[0, spin(8), 0]} />
          <Group position={[-1.1, keys([0, 3], [1.5, -0.75, 'outExpo']), 1.0]} scale={0.82} rotation={[tween(6, -2, { duration: 2.4, ease: 'outExpo' }), tween(32, 16, { duration: 3, ease: 'outExpo' }), 0]}>
            <Mesh geo={shape.box(3.3, 2.5, 0.22, { radius: 0.16, bevel: 0.07 })} material={material.matte(INK)} />
            <Mesh geo={shape.plane(3.08, 2.28, 0.1)} material={material.screen('dash')} position={[0, 0, 0.113]} />
          </Group>
          <Mesh geo={shape.sphere(0.55)} material={material.matte(RED)} position={[3.3, keys([0, 3], [1.9, -1.2, 'outExpo']), -0.9]} />
          <Mesh geo={shape.box(1.0, 1.0, 1.0, { radius: 0.16 }).subtract(shape.sphere(0.62))} material={material.matte(RED)} position={[2.9, -1.25, 1.8]} rotation={[0, spin(24, 20), 0]} />
        </Scene3D>
        <Sheet page={4} name="03 — Built-in 3D" />
        <Layer className="fill">
          <div className="s4-copy">
            <Motion enter="reveal" at={0.7} duration={0.6} className="label"><i className="sq" />03 — Built-in 3D</Motion>
            <Words className="s4-h" text="Model it. Light it. Animate it." at={0.85} step={0.08} enter="rise" style={{ display: 'block' }} />
          </div>
        </Layer>
        <Sfx sound="boom" at="world.start" gain={0.95} />
        <Sfx sound="whoosh" at="world.start+0.1" gain={0.6} />
        <Sfx sound="pop" at="world.start+1.0" gain={0.6} />
        <Sfx sound="pop" at="world.start+1.6" gain={0.5} />
        <Sfx sound="click" at={2.2} gain={0.5} />
      </Scene>

      {/* 5 — Speed: measured, with the limits stated */}
      <Scene id="speed" duration={8} transition={{ type: 'push', duration: 0.6 }}>
        <Backdrop type="gradient" colors={[PAPER, PAPER, PAPER]} />
        <Sheet page={5} name="04 — Speed" />
        <Layer className="fill">
          <div className="s5-head">
            <Motion enter="reveal" at={0.3} duration={0.6} className="label" style={{ marginBottom: 26 }}><i className="sq" />04 — Speed</Motion>
            <Words className="display" text="Faster where motion is what changes." at={0.5} step={0.07} enter="rise" style={{ display: 'block', fontSize: 92 }} />
          </div>
          <div className="bars">
            <div className="bar-row">
              <Motion enter="fade" at={1.3} className="bar-name">KineLume</Motion>
              <div className="bar-track"><Motion enter="reveal" at={1.4} duration={0.9} className="bar-fill lead" style={{ width: 4.9 / 17.8 * 1428 }}>4.9 s</Motion></div>
            </div>
            <div className="bar-row">
              <Motion enter="fade" at={1.7} className="bar-name">Remotion</Motion>
              <div className="bar-track"><Motion enter="reveal" at={1.8} duration={1.0} className="bar-fill rest" style={{ width: 10.7 / 17.8 * 1428 }}>10.7 s</Motion></div>
            </div>
            <div className="bar-row">
              <Motion enter="fade" at={2.1} className="bar-name">HyperFrames</Motion>
              <div className="bar-track"><Motion enter="reveal" at={2.2} duration={1.1} className="bar-fill rest" style={{ width: 1428 }}>17.8 s</Motion></div>
            </div>
          </div>
          <div className="stats">
            <Stagger at={3.0} step={0.35}>
              <Motion enter="rise" distance={50} duration={0.7} className="stat hot"><b>2.2×</b><span>faster than Remotion</span></Motion>
              <Motion enter="rise" distance={50} duration={0.7} className="stat"><b>3.6×</b><span>faster than HyperFrames</span></Motion>
              <Motion enter="rise" distance={50} duration={0.7} className="stat"><b>8×</b><span>less processor time than Remotion</span></Motion>
            </Stagger>
          </div>
          <Motion enter="fade" at={1.2} className="note-a">Moving elements over steady content: 10 s of 1080p30, best of three runs on one machine.</Motion>
          <Motion enter="fade" at={4.8} className="note-b">Changing every pixel on every frame is slower today.</Motion>
        </Layer>
        <Sfx sound="whoosh" at="speed.start" gain={0.4} />
        <Sfx sound="tick" at={1.4} gain={0.5} />
        <Sfx sound="tick" at={1.8} gain={0.4} />
        <Sfx sound="tick" at={2.2} gain={0.4} />
        <Sfx sound="impact" at={3.0} gain={0.45} />
        <Sfx sound="click" at={3.35} gain={0.5} />
        <Sfx sound="click" at={3.7} gain={0.5} />
      </Scene>

      {/* 6 — Agents: a checker that says what is wrong, and how to fix it */}
      <Scene id="agents" duration={8} transition={{ type: 'wipe', duration: 0.6 }}>
        <Backdrop type="gradient" colors={[PAPER, PAPER, PAPER]} />
        <Sheet page={6} name="05 — Made for agents" />
        <Layer className="fill">
          <div className="s6-head">
            <Motion enter="reveal" at={0.3} duration={0.6} className="label" style={{ marginBottom: 26 }}><i className="sq" />05 — Made for agents</Motion>
            <Words className="display" text="It tells an agent what is wrong." at={0.5} step={0.07} enter="rise" style={{ display: 'block', fontSize: 104 }} />
          </div>
          <Live enter="rise" at={0.5} duration={0.8} distance={36} className="term">
            {({ time }) => (
              <pre>
                {TERMINAL.filter((line) => time >= line.at + 0.9).map((line, i) => (
                  <div key={i} className={line.cls} style={{ minHeight: '1.55em' }}>{line.text}</div>
                ))}
                {Math.floor(time * 2) % 2 === 0 ? <span className="caret" /> : null}
              </pre>
            )}
          </Live>
          <div className="points">
            <Stagger at={2.2} step={0.45}>
              <Motion id="p1" enter="right" duration={0.7} distance={60} className="point"><span className="n">1</span><div><h3>Cues, not timestamps</h3><p>“title.land”, “beat.8”. Move one thing and the rest follows.</p></div></Motion>
              <Motion id="p2" enter="right" duration={0.7} distance={60} className="point"><span className="n">2</span><div><h3>Checks before renders</h3><p>Clipped text, low contrast, missing files, broken cues.</p></div></Motion>
              <Motion id="p3" enter="right" duration={0.7} distance={60} className="point"><span className="n">3</span><div><h3>Look without rendering</h3><p>One frame or a contact sheet, in about a second.</p></div></Motion>
            </Stagger>
          </div>
        </Layer>
        <Sfx sound="whoosh" at="agents.start" gain={0.45} />
        <Sfx sound="click" at={1.9} gain={0.5} />
        <Sfx sound="tick" at={2.0} gain={0.5} />
        <Sfx sound="tick" at={2.5} gain={0.4} />
        <Sfx sound="click" at={4.7} gain={0.5} />
        <Sfx sound="pop" at={5.7} gain={0.6} />
        <Sfx sound="click" at="p1.enter+0.15" gain={0.5} />
        <Sfx sound="click" at="p2.enter+0.15" gain={0.5} />
        <Sfx sound="click" at="p3.enter+0.15" gain={0.5} />
      </Scene>

      {/* 7 — Close: the page turns vermilion */}
      <Scene id="close" duration={6} transition={{ type: 'wipe', duration: 0.8 }} effects={{ grain: 0.035 }}>
        <Layer className="fill red" />
        <Sheet page={7} name="Describe it once" red />
        <Layer className="fill on-red">
          <Motion id="mark" enter="pop" at={0.5} duration={0.9} className="mark-wrap"><Mark size={150} disc={INK} cut={PAPER} /></Motion>
          <Words className="close-sub" text="Describe it once. Render it anywhere." at={0.9} step={0.08} enter="rise" />
          <Motion enter="fade" at={3.2} className="close-cmd">kinelume render video.tsx</Motion>
          <Motion enter="fade" at={2.5} className="close-line">React + TypeScript<br />HTML · CSS · GSAP<br />3D built in</Motion>
          <Motion id="name" enter="reveal" at={2.0} duration={1.0} animate={{ y: tween(80, 0, { duration: 1, ease: 'outExpo' }) }} className="close-title">KineLume</Motion>
        </Layer>
        <Sfx sound="swell" at="mark.enter-1.1" gain={0.6} />
        <Sfx sound="impact" at="mark.enter+0.15" gain={0.8} />
        <Sfx sound="stinger" at="name.enter+0.4" gain={0.7} />
        <Sfx sound="click" at={3.2} gain={0.5} />
      </Scene>
    </>
  ),
});
