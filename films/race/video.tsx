// A film that shows its own making: every tile is one of its 600 frames, at the moment KineLume finished it.
// 20 seconds, for tall screens:
//   node films/race/make.mjs                 measures and photographs it (after a change)
//   kinelume render films/race
import { Captions, Layer, Live, Motion, Music, Scene, Sfx, asset, defineVideo, ease, keys, tween } from 'kinelume';
import cities from '../hundred/clip/cities.json';
import { colours, mark } from '../../brand/mark';
import run from './assets/run.json';
import wave from './assets/wave.json';
import score from './score';
import theme from './theme';
import './style.css';

const W = 30, H = 53.5; // a tile: 30 to a row, a row a second
const DONE = run.total, clamp = (x: number) => Math.min(1, Math.max(0, x));

/** The wall of frames. Each row is wiped in while its thirty frames were being rendered. */
const Wall = () => (
  <div className="wall">
    <div className="empty" />
    {Array.from({ length: 20 }, (_, row) => (
      <Motion key={row} id={`row-${row}`} className="second" style={{ top: row * H, backgroundImage: `url('${asset('assets/frames.webp')}')`, backgroundPosition: `0 ${-row * H}px` }}
        animate={{ reveal: tween(0, 1, { at: run.seconds[row]!, duration: Math.max(1 / 60, run.seconds[row + 1]! - run.seconds[row]!), ease: 'linear' }) }} />
    ))}
    {/* You are here. */}
    <Motion id="now" className="now" animate={{ x: keys(...Array.from({ length: 9 }, (_, s) => [[s, 0], [s + 0.999, 29.97 * W]] as [number, number][]).flat()), y: keys(...Array.from({ length: 9 }, (_, s) => [s, s * H, 'hold'] as [number, number, 'hold'])) }} />
  </div>
);

const hours = Array.from({ length: 7 }, (_, i) => cities.filter((c) => c.time && Number(c.time.slice(0, 2)) === i + 5).length);
const most = Math.max(...hours);

const SHAPES = [[900, 506], [760, 760], [506, 900]] as const;
/** A frame that goes from one shape to the next on the beat. */
function Frame({ time }: { time: number }) {
  const [a, b, p] = time < 0.75 ? [0, 0, 0] : time < 1.25 ? [0, 1, ease('outExpo', (time - 0.75) / 0.45)] : [1, 2, ease('outExpo', (time - 1.25) / 0.45)];
  const w = SHAPES[a]![0] + (SHAPES[b]![0] - SHAPES[a]![0]) * p, h = SHAPES[a]![1] + (SHAPES[b]![1] - SHAPES[a]![1]) * p;
  return <div className="frame" style={{ width: w, height: h, left: (900 - w) / 2, top: (900 - h) / 2 }}><svg viewBox="18 10 70 80"><path d={mark.body} fill={colours.ink} /><path d={mark.beam} fill={colours.flare} /></svg></div>;
}

const SAY = [['Captions', 0.1, 0.55], ['that', 0.55, 0.75], ['follow', 0.75, 1.05], ['every', 1.05, 1.3], ['word.', 1.3, 1.9]].map(([text, start, end]) => ({ text, start, end }));

export default defineVideo({
  width: 1080, height: 1920, fps: 30, theme,
  render: () => (
    <>
      <Music score={score} gain={1} />

      <Scene id="race" duration={8.5}>
        <Layer className="race">
          <Motion id="long" className="head" enter="rise" exit="fade" at={0.05} until={DONE - 0.05} exitDuration={0.15}>This video is<br />20 seconds long.</Motion>
          <Motion id="done" className="head" enter="rise" at={DONE} duration={0.4}>Rendered.<br /><b>In {Number(DONE.toFixed(1))} seconds.</b></Motion>
          <Wall />
          <Live id="count" className="count" at={0}>{({ time }) => {
            let k = 0;
            while (k < 20 && run.seconds[k + 1]! <= time) k++;
            const n = time >= DONE ? 600 : time < run.seconds[0]! ? 0 : Math.min(600, Math.round((k + clamp((time - run.seconds[k]!) / Math.max(0.01, (run.seconds[k + 1] ?? DONE) - run.seconds[k]!))) * 30));
            return <><b>{n}</b> of 600 frames rendered</>;
          }}</Live>
          <Motion id="here" className="here" enter="fade" at={0.4}><i /> the frame you are watching</Motion>
        </Layer>
        <Sfx sound="boom" at={DONE} gain={0.45} pitch={3} />
      </Scene>

      <Scene id="spare" duration={1.5} transition={{ type: 'push', duration: 0.35 }}>
        <Layer className="flare"><Motion id="spare-a" className="huge" enter="rise" at={0.1}>So, while<br />we have<br />time:</Motion></Layer>
        <Sfx sound="zap" at={0} gain={0.45} />
      </Scene>

      <Scene id="captions" duration={2} transition={{ type: 'whip', duration: 0.3 }}>
        <Layer className="paper" />
        <Captions source={SAY} mode="build" position="middle" maxWords={5} style={{ font: "700 176px/1.02 var(--kl-display)", letterSpacing: "-0.05em", color: "#14171c", background: "none", textAlign: "left", width: 900, padding: 0, textShadow: "none" }} />
        <Sfx sound="whoosh" at={-0.1} duration={0.4} gain={0.45} pitch={7} />
      </Scene>

      <Scene id="chart" duration={2} transition={{ type: 'push', direction: 'up', duration: 0.35 }}>
        <Layer className="chart">
          <Motion id="chart-head" className="head" enter="rise" at={0.05}>Charts, from<br />your data.</Motion>
          <div className="bars">{hours.map((n, i) => (
            <div key={i} className="bar"><Motion id={`bar-${i}`} className={n === most ? 'fill top' : 'fill'} style={{ height: (n / most) * 760 + 60 }} animate={{ y: tween((n / most) * 760 + 64, 0, { at: 0.12 + i * 0.05, duration: 0.7, ease: 'outExpo' }) }}><span>{n}</span></Motion></div>
          ))}</div>
          <div className="axis">{hours.map((_, i) => <span key={i}>{i + 5}h</span>)}</div>
          <p>Sunrise on 1 January 2027 in 100 cities</p>
        </Layer>
        <Sfx sound="whoosh" at={-0.1} duration={0.4} gain={0.35} pitch={3} />
      </Scene>

      <Scene id="shapes" duration={2} transition={{ type: 'slide', direction: 'left', duration: 0.35 }}>
        <Layer className="flare">
          <Motion id="shapes-head" className="head" enter="rise" at={0.05}>One file.<br />Every shape.</Motion>
          <Live id="frame" className="stage">{({ time }) => <Frame time={time} />}</Live>
        </Layer>
        <Sfx sound="zap" at={0.72} duration={0.2} gain={0.3} pitch={7} /><Sfx sound="zap" at={1.22} duration={0.2} gain={0.3} pitch={12} />
      </Scene>

      <Scene id="sound" duration={1.5} transition={{ type: 'wipe', duration: 0.35 }}>
        <Layer className="paper">
          <Motion id="sound-head" className="head" enter="rise" at={0.05}>And the sound<br />you hear.</Motion>
          {(['quiet', 'loud'] as const).map((kind) => (
            <Motion key={kind} id={`wave-${kind}`} className={`wave ${kind}`} animate={kind === 'loud' ? { reveal: tween(0, 1, { duration: 1.5, ease: 'linear' }) } : undefined}>
              <svg viewBox="0 0 900 600">{wave.map((v, i) => <rect key={i} x={i * 15 + 3} y={300 - Math.max(6, v * 290)} width={9} height={Math.max(12, v * 580)} rx={4.5} />)}</svg>
            </Motion>
          ))}
        </Layer>
      </Scene>

      <Scene id="end" duration={2.5} transition={{ type: 'push', direction: 'up', duration: 0.35 }}>
        <Layer className="last">
          <Motion id="name" className="wordmark" enter="rise" at={0.08}><svg viewBox="18 10 70 80"><path d={mark.body} fill={colours.porcelain} /><path d={mark.beam} fill={colours.flare} /></svg><span>ineLume</span></Motion>
          <Motion id="what" className="what" enter="rise" at={0.2}>Video, written as code.</Motion>
          <Motion id="by" className="by" enter="fade" at={0.35}>by ZorQelis AI</Motion>
        </Layer>
        <Sfx sound="glitch" at={0} gain={0.3} />
      </Scene>
    </>
  ),
});
