// Astra: one night's run of a wolf pack, for tall screens. 36 seconds:
//   kinelume render examples/astra --motion-blur 4
// Every wolf is one Kiln model (models/wolf.ts) on a skeleton (worlds/wolf.ts); worlds/pack.ts has the five shots.
import { Layer, Motion, Music, Scene, Scene3D, Sfx, World, defineVideo } from 'kinelume';
import theme from './theme';
import './style.css';

const shot = (name: string, samples = 24) => (
  <Scene3D lighting="none" samples={samples} look={{ tonemap: 'agx', ao: 0.5, aoRadius: 0.4, glow: 0.12 }}><World src="worlds/pack.ts" props={{ shot: name }} /></Scene3D>
);
const Line = ({ id, children, at = 0.5, until, day }: { id: string; children: string; at?: number; until: number; day?: boolean }) => (
  <Layer className={day ? 'copy day' : 'copy'}><Motion id={id} className="line" enter="rise" exit="fade" at={at} until={until}>{children}</Motion></Layer>
);

export default defineVideo({
  width: 1080, height: 1920, fps: 30, theme,
  render: () => (
    <>
      <Music style="cinematic" gain={0.95} arc={[[0, 0.18], [0.16, 0.3], [0.167, 0.72], [0.38, 0.82], [0.39, 0.7], [0.54, 0.78], [0.556, 1], [0.69, 1], [0.7, 0.3], [0.8, 0.45], [0.86, 0.6], [1, 0.2]]} />
      <Scene id="ridge" duration={6}>{shot('ridge')}<Line id="first" at={0.8} until={5} day>At first light</Line></Scene>
      <Scene id="run" duration={4}>{shot('run')}<Line id="run-line" at={0.2} until={3.4} day>they run</Line><Sfx sound="boom" at={0} gain={0.5} /></Scene>
      <Scene id="beside" duration={4}>{shot('beside')}</Scene>
      <Scene id="trees" duration={6}>{shot('trees')}<Line id="trees-line" at={0.5} until={4.6}>through the trees,</Line><Sfx sound="whoosh" at={0} gain={0.5} /></Scene>
      <Scene id="edge" duration={5}>{shot('edge')}<Line id="edge-line" at={0.4} until={4} day>over the edge,</Line><Sfx sound="boom" at={0} gain={0.6} /></Scene>
      <Scene id="stars" duration={11}>
        {shot('stars')}
        <Line id="stars-line" at={0.6} until={3.4}>to the stars.</Line>
        <Layer className="title">
          <Motion id="astra" className="name" enter="fade" at={7.4} duration={1.4}>ASTRA</Motion>
          <Motion id="by" className="by" enter="fade" at={8.4} duration={1}>Made with KineLume</Motion>
        </Layer>
        <Sfx sound="shimmer" at={4.6} gain={0.6} /><Sfx sound="shimmer" at={5.6} gain={0.5} /><Sfx sound="stinger" at={7.4} gain={0.5} />
      </Scene>
    </>
  ),
});
