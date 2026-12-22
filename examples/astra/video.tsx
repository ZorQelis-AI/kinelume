// Astra: one night's run of a wolf pack, for tall screens. 36 seconds:
//   kinelume render examples/astra --motion-blur 4
// Every wolf is one Kiln model (models/wolf.ts) on a skeleton (worlds/wolf.ts); worlds/pack.ts has the five shots.
import { Layer, Motion, Music, Scene, Scene3D, Sfx, World, defineVideo } from 'kinelume';
import score from './score';
import theme from './theme';
import './style.css';

const shot = (name: string, samples = 24) => (
  <Scene3D lighting="none" samples={samples} look={{ tonemap: 'agx', ao: 0.5, aoRadius: 0.4, glow: 0.12 }}><World src="worlds/pack.ts" props={{ shot: name }} /></Scene3D>
);
const Line = ({ id, children, at = 0.5, until, day }: { id: string; children: string; at?: number; until: number; day?: boolean }) => (
  <Layer className={day ? 'copy day' : 'copy'}><Motion id={id} className="line" enter="rise" exit="fade" at={at} until={until}>{children}</Motion></Layer>
);

/** Paws in snow: the stride of the gallop, 2.25 times a second. */
const paws = (seconds: number, gain: number) => Array.from({ length: Math.floor(seconds * 2.25) * 2 }, (_, i) => <Sfx key={i} sound="crunch" at={(Math.floor(i / 2) + (i % 2) * 0.7) / 2.25} gain={gain * (i % 2 ? 0.6 : 0.85)} pan={i % 2 ? 0.25 : -0.2} />);

export default defineVideo({
  width: 1080, height: 1920, fps: 30, theme,
  render: () => (
    <>
      <Music score={score} gain={1} />
      <Scene id="ridge" duration={6}>{shot('ridge')}<Line id="first" at={0.8} until={5} day>At first light</Line>
        <Sfx sound="wind" at={0} duration={6.3} gain={0.6} fadeIn={0.6} fadeOut={0.4} />{[4.6, 5.02, 5.4, 5.72].map((at) => <Sfx key={at} sound="crunch" at={at} gain={0.7} />)}</Scene>
      <Scene id="run" duration={4}>{shot('run')}<Line id="run-line" at={0.2} until={3.4} day>they run</Line>{paws(4, 0.62)}</Scene>
      <Scene id="beside" duration={4}>{shot('beside')}{paws(4, 0.9)}<Sfx sound="whoosh" at={0.1} duration={1.1} gain={0.35} pitch={-6} /></Scene>
      <Scene id="trees" duration={6}>{shot('trees')}<Line id="trees-line" at={0.5} until={4.6}>through the trees,</Line>{paws(6, 0.5)}<Sfx sound="wind" at={0} duration={6} gain={0.3} pitch={-4} />
        {[0.35, 1.1, 1.75, 2.6, 3.3, 4.2, 4.9].map((at, i) => <Sfx key={at} sound="whoosh" at={at} duration={0.42} gain={0.42} pitch={-3 + (i % 3) * 2} pan={i % 2 ? 0.5 : -0.5} />)}</Scene>
      <Scene id="edge" duration={5}>{shot('edge')}<Line id="edge-line" at={0.4} until={4} day>over the edge,</Line>
        <Sfx sound="wind" at={0} duration={5.2} gain={0.5} pitch={3} fadeIn={0.05} />{[0.2, 1.45, 2.7, 3.95].map((at) => <Sfx key={at} sound="whoosh" at={at} duration={1.3} gain={0.32} pitch={-8} />)}</Scene>
      <Scene id="stars" duration={11}>
        {shot('stars')}
        <Line id="stars-line" at={0.6} until={3.4}>to the stars.</Line>
        <Layer className="title">
          <Motion id="astra" className="name" enter="fade" at={7.4} duration={1.4}>ASTRA</Motion>
          <Motion id="by" className="by" enter="fade" at={8.4} duration={1}>Made with KineLume</Motion>
        </Layer>
        <Sfx sound="wind" at={0} duration={7} gain={0.22} pitch={-3} fadeOut={3} /><Sfx sound="howl" at={1} gain={0.95} pan={-0.1} /><Sfx sound="howl" at={3.3} duration={3} gain={0.24} pitch={3} pan={0.6} /><Sfx sound="howl" at={4} duration={2.8} gain={0.16} pitch={-2} pan={-0.7} />
      </Scene>
    </>
  ),
});
