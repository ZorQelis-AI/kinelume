// Descent: a drop of rain falls to the floor of the sea. 40 seconds:
//   kinelume render examples/descent --motion-blur 4
// models/sea.ts has everything that lives there, worlds/deep.ts the six places, worlds/water.ts the water.
import { Layer, Live, Motion, Music, Scene, Scene3D, Sfx, World, defineVideo, evaluate, keys } from 'kinelume';
import theme from './theme';
import './style.css';

const place = (name: string, samples = 32) => (
  <Scene3D lighting="none" samples={samples} look={{ tonemap: 'agx', ao: 0.5, aoRadius: 0.4, glow: 0.14 }}><World src="worlds/deep.ts" props={{ place: name }} /></Scene3D>
);
/** Metres under the surface, by the film's second. The drop falls fastest between two places. */
const DEPTH = keys([6.55, 0], [10, 14, 'inQuad'], [11, 20, 'linear'], [16.6, 34, 'linear'], [18.4, 612, 'inOutCubic'], [23.6, 700, 'linear'], [25.4, 2360, 'inOutCubic'], [29.5, 2400, 'outCubic']);
const Metres = ({ from }: { from: number }) => (
  <Layer><Live id={`metres-${from}`} className="metres">{({ time }) => { const m = evaluate(DEPTH, from + time, 0); return m >= 0.5 ? <>{Math.round(m).toLocaleString('en-US')} <span>m</span></> : null; }}</Live></Layer>
);
const Line = ({ id, children, at = 0.7, until }: { id: string; children: string; at?: number; until: number }) => (
  <Layer><Motion id={id} className="line" enter="rise" exit="fade" at={at} until={until}>{children}</Motion></Layer>
);

export default defineVideo({
  width: 1920, height: 1080, fps: 30, theme,
  render: () => (
    <>
      <Music style="cinematic" gain={0.9} arc={[[0, 0.16], [0.14, 0.24], [0.155, 0.6], [0.4, 0.5], [0.45, 0.66], [0.6, 0.5], [0.63, 0.85], [0.78, 0.9], [0.81, 0.24], [0.87, 0.62], [1, 0.2]]} />
      <Scene id="leaf" duration={6}>
        {place('leaf')}<Line id="leaf-line" until={4.6}>One drop of rain</Line>
        {[1.1, 2.3, 3.6].map((at) => <Sfx key={at} sound="tick" at={at} gain={0.35} />)}<Sfx sound="pop" at={4.75} gain={0.6} />
      </Scene>
      <Scene id="surface" duration={5}>
        {place('surface')}<Metres from={6} /><Line id="surface-line" at={0.9} until={4.2}>falls into the sea,</Line>
        <Sfx sound="boom" at={0.55} gain={0.7} />
      </Scene>
      <Scene id="kelp" duration={7} transition={{ type: 'fade', duration: 0.6 }}>
        {place('kelp')}<Metres from={11} /><Line id="kelp-line" until={5}>down through the green,</Line>
        <Sfx sound="riser" at={5.5} gain={0.4} />
      </Scene>
      <Scene id="jelly" duration={7} transition={{ type: 'fade', duration: 0.6 }}>
        {place('jelly')}<Metres from={18} /><Line id="jelly-line" until={5}>past the last daylight,</Line>
        <Sfx sound="shimmer" at={0.6} gain={0.5} /><Sfx sound="riser" at={5.5} gain={0.5} />
      </Scene>
      <Scene id="vent" duration={7} transition={{ type: 'fade', duration: 0.6 }}>
        {place('vent')}<Metres from={25} /><Line id="vent-line" until={6}>to a fire the sun has never seen.</Line>
        <Sfx sound="boom" at={0.3} gain={0.7} />
      </Scene>
      <Scene id="title" duration={8} transition={{ type: 'fade', duration: 0.8 }}>
        {place('title', 16)}
        <Layer><Motion id="by" className="by" enter="fade" at={5} duration={1}>Made with KineLume</Motion></Layer>
        <Sfx sound="shimmer" at={2.2} gain={0.5} /><Sfx sound="stinger" at={3.6} gain={0.45} />
      </Scene>
    </>
  ),
});
