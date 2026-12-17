// The KineLume showcase: every authoring route in one video.
import { gsap } from 'gsap';
import {
  Backdrop, Group, Gsap, HtmlClip, Instances, Layer, Live, Mesh, Motion, Music, Particles, Scene, Scene3D, Sfx,
  Stagger, Text3D, Words, camera, defineVideo, material, shape, themes, tween, spin, keys,
} from 'kinelume';
import './showcase.css';

const theme = themes.aurora;

const cards = [
  { n: '01', title: 'Structure', tool: 'React + TypeScript', body: 'What exists, and when. Typed, so mistakes fail early.', code: '<Scene id="intro">' },
  { n: '02', title: 'Look', tool: 'HTML + CSS', body: 'Any layout, type or effect the browser can draw.', code: 'backdrop, grid, gradient' },
  { n: '03', title: 'Motion', tool: 'GPU first, GSAP too', body: 'The GPU moves photographs. The browser rests.', code: 'enter="rise"' },
];

/** Frame-driven React: a chart that is a pure function of time. */
function Chart({ time }: { time: number }) {
  const values = [42, 58, 51, 73, 66, 88, 96];
  return (
    <div className="chart">
      {values.map((value, i) => {
        const p = Math.min(1, Math.max(0, (time - 0.5 - i * 0.12) / 0.9));
        const grown = 1 - (1 - p) ** 4;
        return (
          <div key={i} className="bar-slot">
            <span className="bar-value" style={{ opacity: grown }}>{Math.round(value * grown)}</span>
            <div className="bar" style={{ height: `${value * grown * 2.8}px` }} />
          </div>
        );
      })}
    </div>
  );
}

export default defineVideo({
  theme,
  render: () => (
    <>
      <Music style="ambient" gain={0.75} />

      <Scene id="intro" duration={4.2} camera={{ scale: tween(1, 1.07, { duration: 4.2, ease: 'linear' }) }}>
        <Backdrop type="aurora" />
        <Particles type="dust" count={240} seed={3} />
        <Layer className="center">
          <Motion enter="blur" at={0.2} className="kicker">A video framework for AI agents</Motion>
          <Motion id="title" enter="tilt" at={0.45} duration={1.2} depth={0.4} className="title">KineLume</Motion>
          <Motion enter="reveal" at="title.land-0.5" duration={0.9} className="rule" />
          <Words className="sub" text="Typed structure. Web looks. GPU motion." at="title.land-0.35" step={0.09} />
        </Layer>
        <Sfx sound="whoosh" at={0.3} gain={0.7} />
        <Sfx sound="impact" at="title.land-0.55" gain={0.55} />
      </Scene>

      <Scene id="hybrid" duration={6.6} transition="zoom">
        <Backdrop type="gradient" />
        <Layer className="page">
          <Motion id="heading" enter="rise" at={0.35} className="heading">One job for each technology</Motion>
          <div className="cards">
            <Stagger at={0.7} step={0.22}>
              {cards.map((card) => (
                <Motion key={card.n} id={`card-${card.n}`} enter="tilt" duration={1} className="card">
                  <span className="card-number">{card.n}</span>
                  <h2>{card.title}</h2>
                  <h3>{card.tool}</h3>
                  <p>{card.body}</p>
                  <code>{card.code}</code>
                </Motion>
              ))}
            </Stagger>
          </div>
          <Gsap
            className="meter"
            enter="fade"
            at={1.6}
            timelineAt={1.8}
            build={(root) => {
              const fill = root.querySelector('.meter-fill')!;
              const label = root.querySelector('.meter-label')!;
              const count = { value: 0 };
              return gsap.timeline()
                .fromTo(fill, { scaleX: 0 }, { scaleX: 1, duration: 2.2, ease: 'power3.inOut' }, 0)
                .to(count, { value: 100, duration: 2.2, ease: 'power3.inOut', onUpdate: () => { label.textContent = `GSAP timeline ${Math.round(count.value)}%`; } }, 0);
            }}
          >
            <span className="meter-label">GSAP timeline 0%</span>
            <div className="meter-track"><div className="meter-fill" /></div>
          </Gsap>
        </Layer>
        <Sfx sound="pop" at="card-01.enter" />
        <Sfx sound="pop" at="card-02.enter" />
        <Sfx sound="pop" at="card-03.enter" />
      </Scene>

      <Scene id="fallback" duration={4.6} transition="wipe">
        <Backdrop type="grid" intensity={0.55} speed={1.4} />
        <Layer className="page">
          <Motion enter="left" at={0.3} className="heading left">Or drive every frame yourself</Motion>
          <Motion enter="fade" at={0.5} className="note">Live React on the left, a plain HTML file on the right.</Motion>
          <Live className="chart-card" enter="rise" at={0.4}>
            {({ time }) => <Chart time={time} />}
          </Live>
        </Layer>
        <Layer>
          <HtmlClip src="clips/orbit.html" enter="scale" at={0.5} style={{ left: 1070, top: 250, width: 720, height: 720 }} />
        </Layer>
        <Sfx sound="whoosh" at="fallback.start" gain={0.6} />
        <Sfx sound="tick" at="fallback.start+0.9" />
      </Scene>

      <Scene id="depth" duration={5.6} transition={{ type: 'zoom', duration: 0.8 }}>
        <Backdrop type="spotlight" intensity={0.9} />
        <Particles type="bokeh" count={36} seed={11} />
        <Layer id="app" texture size={[390, 844]} className="app">
          <div className="app-status"><span>9:41</span><span>●●●</span></div>
          <p className="app-kicker">Now playing</p>
          <div className="app-art"><div className="app-orb" /></div>
          <h2>Northern Light</h2>
          <p className="app-sub">KineLume Sessions</p>
          <div className="app-progress"><div /></div>
          <div className="app-controls"><span>‹‹</span><span className="app-play">❚❚</span><span>››</span></div>
        </Layer>
        <Scene3D
          camera={camera.orbit({ radius: 12, height: keys([0, 1.6], [5.6, 0.4, 'inOutCubic']), azimuth: tween(-24, 16, { duration: 5.6, ease: 'inOutCubic' }), fov: 30, aperture: 0.07 })}
          samples={6}
          ground={-3.05}
        >
          <Group position={[2.4, keys([0, -1.2], [1.6, 0.05, 'outExpo']), 0]} rotation={[tween(14, -3, { duration: 2.4, ease: 'outExpo' }), tween(-62, -14, { duration: 2.8, ease: 'outExpo' }), -3]}>
            <Mesh geo={shape.box(2.46, 5.12, 0.3, { radius: 0.4, bevel: 0.13 })} material={material.metal('#3a3f55')} />
            <Mesh geo={shape.plane(2.26, 4.892, 0.3)} material={material.screen('app')} position={[0, 0, 0.153]} />
          </Group>
          <Mesh geo={shape.torus(0.95, 0.24)} material={material.metal(theme.colors.accent, { roughness: 0.18 })} position={[4.7, 1.5, -2.2]} rotation={[spin(26, 30), spin(34), 0]} />
          <Mesh geo={shape.sphere(0.62)} material={material.metal('#cfe9ff', { roughness: 0.08 })} position={[0.5, keys([0, -2], [2, -1.55, 'outCubic'], [5.6, -1.25, 'inOutCubic']), 1.3]} />
          <Mesh geo={shape.box(1, 1, 1, { radius: 0.2 }).subtract(shape.sphere(0.62))} material={material.plastic(theme.colors.accent2)} position={[4.6, -1.7, 0.2]} rotation={[spin(22, 20), spin(31, 40), 10]} />
          <Text3D text="3D" size={2.3} depth={0.5} material={material.metal('#8f86ff', { roughness: 0.24 })} position={[-0.4, 1.7, -4]} rotation={[0, tween(-22, 10, { duration: 5.6 }), 0]} />
          <Instances geo={shape.box(0.11, 0.11, 0.11, { radius: 0.02 })} material={material.emissive(theme.colors.accent2, 1.6)} count={60} layout="ring" spacing={2.5} wave={0.2} position={[2.6, -0.9, 0]} rotation={[0, spin(9), 0]} />
        </Scene3D>
        <Layer className="side">
          <Motion enter="rise" at={0.6} className="kicker">KineLume 3D</Motion>
          <Words className="heading wrap" text="Model, light and animate in one timeline" at={0.8} step={0.07} />
          <Motion enter="rise" at={1.7} className="note">Closed meshes built on the CPU. Physically based rendering on the GPU.</Motion>
        </Layer>
        <Sfx sound="whoosh" at="depth.start" />
        <Sfx sound="impact" at="depth.start+0.7" gain={0.4} />
      </Scene>

      <Scene id="outro" duration={3.8} transition="iris">
        <Backdrop type="aurora" speed={1.6} />
        <Particles type="confetti" count={170} seed={8} at={0.8} />
        <Layer className="center">
          <Motion id="logo" enter="pop" at={0.45} duration={1} className="title">KineLume</Motion>
          <Words className="sub" text="Describe it once. Render it anywhere." at="logo.land-0.4" />
          <Motion enter="rise" at="logo.land" className="pill">Apache 2.0 · open source</Motion>
        </Layer>
        <Sfx sound="riser" at="outro.start-1.2" gain={0.5} />
        <Sfx sound="shimmer" at="logo.enter+0.1" />
      </Scene>
    </>
  ),
});
