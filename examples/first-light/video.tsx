// First Light: a spark lights a lamp, the lamp a picture, and the picture becomes a world. 40 seconds:
//   kinelume render examples/first-light --motion-blur 4
// models/ holds the clockwork, the projector and the island; worlds/ one file for each shot.
import { Layer, Motion, Music, Scene, Scene3D, Sfx, World, defineVideo } from 'kinelume';
import score from './score';
import theme from './theme';
import './style.css';

const world = (name: string, samples = 32, ao = 0) => (
  <Scene3D lighting="none" samples={samples} look={{ tonemap: 'agx', ao, aoRadius: 0.3 }}><World src={`worlds/${name}.ts`} /></Scene3D>
);
const Line = ({ id, children, at = 0.6, until, low }: { id: string; children: string; at?: number; until: number; low?: boolean }) => (
  <Layer><Motion id={id} className={low ? 'line low' : 'line'} enter="rise" exit="fade" at={at} until={until}>{children}</Motion></Layer>
);

export default defineVideo({
  width: 1920, height: 1080, fps: 30, theme,
  render: () => (
    <>
      <Music score={score} gain={1} />
      <Scene id="fuse" duration={6}>{world('fuse', 40)}<Line id="spark" at={1} until={5}>It starts with a spark.</Line>
        <Sfx sound="spark" at={0.4} gain={0.8} /><Sfx sound="fuse" at={0.55} duration={5.5} gain={0.62} volume={[[0, 0.5], [3.6, 0.7], [5.3, 1.5]]} fadeOut={0.06} /></Scene>
      <Scene id="bulb" duration={4}>{world('bulb', 40)}
        <Sfx sound="switch" at={0} gain={0.7} /><Sfx sound="hum" at={0.05} duration={3.95} gain={0.3} fadeIn={1.2} /></Scene>
      <Scene id="clockwork" duration={4}>
        {world('clockwork', 40, 0.8)}<Line id="moves" at={0.5} until={3.6}>Then something moves.</Line>
        <Sfx sound="clockwork" gain={0.8} fadeIn={0.05} fadeOut={0.1} />
      </Scene>
      <Scene id="projector" duration={6}>{world('projector', 40, 0.7)}
        <Sfx sound="switch" at={0.5} gain={0.9} /><Sfx sound="projector" at={0.6} gain={0.7} volume={[[0, 1], [3.4, 0.8], [5.3, 0.1]]} /></Scene>
      <Scene id="island" duration={10}>
        {world('island', 32, 0.7)}<Line id="world" at={2.6} until={6.4} low>And a world appears.</Line>
        <Sfx sound="sea" at={-1.2} duration={11.2} gain={0.5} fadeIn={1.6} fadeOut={1.4} /><Sfx sound="rumble" at={1.2} duration={2.2} gain={0.4} fadeIn={0.8} fadeOut={1} />
        <Sfx sound="gull" at={0.7} gain={0.4} pan={-0.6} /><Sfx sound="gull" at={4.6} gain={0.32} pan={0.6} pitch={-2} />{Array.from({ length: 6 }, (_, i) => <Sfx key={i} sound="knock" at={3.1 + i * 0.22} gain={0.28} pitch={i} pan={0.35} />)}<Sfx sound="night" at={7.2} duration={3} gain={0.6} fadeIn={1.2} fadeOut={0.8} />
      </Scene>
      <Scene id="sunrise" duration={10} transition={{ type: 'fade', duration: 0.6 }}>
        {world('orbit', 32)}
        <Layer>
          <div className="beats">{['No camera.', 'No footage.', 'Just code.'].map((text, i) => <Motion key={text} id={`beat-${i}`} enter="rise" exit="fade" at={0.9 + i * 0.7} until={4.6}>{text}</Motion>)}</div>
          <Motion id="name" className="name" enter="fade" at={5.6} duration={1.4}>FIRST LIGHT</Motion>
          <Motion id="by" className="by" enter="fade" at={6.8} duration={1}>Made with KineLume</Motion>
        </Layer>
        <Sfx sound="air" at={0} duration={6} gain={0.6} fadeIn={1} fadeOut={1.5} />
      </Scene>
    </>
  ),
});
