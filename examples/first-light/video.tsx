// First Light: a spark lights a lamp, the lamp a picture, and the picture becomes a world. 40 seconds:
//   kinelume render examples/first-light --motion-blur 4
// models/ holds the clockwork, the projector and the island; worlds/ one file for each shot.
import { Layer, Motion, Music, Scene, Scene3D, Sfx, World, defineVideo } from 'kinelume';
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
      <Music style="cinematic" gain={0.95} arc={[[0, 0.2], [0.14, 0.32], [0.15, 0.5], [0.25, 0.62], [0.35, 0.7], [0.49, 0.62], [0.5, 1], [0.66, 0.95], [0.74, 0.45], [0.76, 0.34], [0.88, 0.7], [1, 0.25]]} />
      <Scene id="fuse" duration={6}>{world('fuse', 40)}<Line id="spark" at={1} until={5}>It starts with a spark.</Line><Sfx sound="riser" at={4.4} gain={0.45} /></Scene>
      <Scene id="bulb" duration={4}>{world('bulb', 40)}<Sfx sound="impact" at={0.1} gain={0.45} /></Scene>
      <Scene id="clockwork" duration={4}>
        {world('clockwork', 40, 0.8)}<Line id="moves" at={0.5} until={3.6}>Then something moves.</Line>
        {Array.from({ length: 16 }, (_, i) => <Sfx key={i} sound="tick" at={i * 0.25} gain={i % 4 ? 0.4 : 0.6} />)}
      </Scene>
      <Scene id="projector" duration={6}>{world('projector', 40, 0.7)}<Sfx sound="click" at={0.55} gain={0.8} /><Sfx sound="boom" at={0.6} gain={0.4} /><Sfx sound="riser" at={4.4} gain={0.55} /></Scene>
      <Scene id="island" duration={10}>
        {world('island', 32, 0.7)}<Line id="world" at={2.6} until={6.4} low>And a world appears.</Line>
        <Sfx sound="boom" at={0.1} gain={0.55} />{Array.from({ length: 7 }, (_, i) => <Sfx key={i} sound="pop" at={2 + i * 0.25} gain={0.4} />)}<Sfx sound="shimmer" at={8.2} gain={0.5} />
      </Scene>
      <Scene id="sunrise" duration={10} transition={{ type: 'fade', duration: 0.6 }}>
        {world('orbit', 32)}
        <Layer>
          <div className="beats">{['No camera.', 'No footage.', 'Just code.'].map((text, i) => <Motion key={text} id={`beat-${i}`} enter="rise" exit="fade" at={0.9 + i * 0.7} until={4.6}>{text}</Motion>)}</div>
          <Motion id="name" className="name" enter="fade" at={5.6} duration={1.4}>FIRST LIGHT</Motion>
          <Motion id="by" className="by" enter="fade" at={6.8} duration={1}>Made with KineLume</Motion>
        </Layer>
        <Sfx sound="swell" at={3.9} gain={0.5} /><Sfx sound="stinger" at={5.4} gain={0.55} />
      </Scene>
    </>
  ),
});
