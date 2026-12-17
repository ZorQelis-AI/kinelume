import { AbsoluteFill, Composition, Easing, continueRender, delayRender, interpolate, registerRoot, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import '../../shared/spec.js';
import '../../shared/scene.css';

const { BENCH } = globalThis as any;

const font = new FontFace('BenchInter', `url(${staticFile('inter.woff2')})`, { weight: '100 900' });
const handle = delayRender('font');
font.load().then(() => { document.fonts.add(font); continueRender(handle); });

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

function useTime() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  return { t, zoom: interpolate(t, [0, BENCH.seconds], [1, BENCH.zoom], clamp) };
}

function enter(t: number, name: string) {
  const [at, distance] = BENCH.enter[name];
  const opacity = interpolate(t, [at, at + BENCH.fade], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  const y = interpolate(t, [at, at + BENCH.move], [distance, 0], { ...clamp, easing: Easing.out(Easing.exp) });
  return { opacity, transform: `translateY(${y}px)` };
}

const Cards = () => {
  const { t, zoom } = useTime();
  return (
    <AbsoluteFill className="bg" style={{ transform: `scale(${zoom})` }}>
      <div className="fill" />
      <div className="kicker" style={enter(t, 'kicker')}>QUARTERLY PRODUCT UPDATE</div>
      <div className="heading" style={enter(t, 'heading')}>Three things that shipped this season</div>
      <div className="lead" style={enter(t, 'lead')}>Faster rendering, calmer workflows and a system that checks itself.</div>
      {BENCH.cards.map((card: any, i: number) => (
        <div key={card.title} className={`card card${i}`} style={enter(t, `card${i}`)}>
          <div className="icon" />
          <h2>{card.title}</h2>
          <p>{card.body}</p>
          <span className="tag">{card.tag}</span>
        </div>
      ))}
    </AbsoluteFill>
  );
};

const Live = () => {
  const { t, zoom } = useTime();
  const v = BENCH.live(t);
  return (
    <AbsoluteFill className="bg" style={{ transform: `scale(${zoom})` }}>
      <div className="fill" />
      <div className="kicker">LIVE METRICS</div>
      <div className="heading">Events processed this quarter</div>
      <div className="total">{v.total}</div>
      <div className="bars">
        {v.bars.map((bar: any, i: number) => (
          <div className="slot" key={i}><span className="value">{bar.label}</span><div className="bar" style={{ height: bar.height }} /></div>
        ))}
      </div>
      <div className="track"><div className="progress" style={{ width: `${v.progress}%` }} /></div>
    </AbsoluteFill>
  );
};

const shape = { durationInFrames: BENCH.seconds * BENCH.fps, fps: BENCH.fps, width: 1920, height: 1080 };

registerRoot(() => (
  <>
    <Composition id="cards" component={Cards} {...shape} />
    <Composition id="live" component={Live} {...shape} />
  </>
));
