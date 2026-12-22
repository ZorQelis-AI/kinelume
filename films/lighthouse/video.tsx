// A lighthouse, from a text file: what Kiln, KineLume's modeler, does. 34 seconds, in both shapes from this one file:
//   kinelume render films/lighthouse --motion-blur 4
//   kinelume render films/lighthouse --motion-blur 4 --props '{"vertical":true}' -o films/lighthouse/out/lighthouse-9x16.mp4
// models/lighthouse.ts is the whole model; the code on screen is the call that makes each part, shortened to fit.
import { Layer, Motion, Music, Scene, Scene3D, Sfx, World, defineVideo } from 'kinelume';
import score from './score';
import theme from './theme';
import './style.css';

/** One step of the building per bar: what it is, and the call that makes it. */
const STEPS = [
  { id: 'land', head: 'Raise the land.', code: 'form.grid(14, 12, { height })', sound: 'rumble', gain: 0.7 },
  { id: 'tower', head: 'Turn the tower.', code: 'form.lathe(profile)', sound: 'ratchet', gain: 0.6 },
  { id: 'windows', head: 'Cut the windows.', code: 'wall.subtract(...holes)', sound: 'knock', gain: 0.8 },
  { id: 'railing', head: 'Repeat a railing.', code: 'post.radial(24)', sound: 'clank', gain: 0.22 },
  { id: 'lens', head: 'Stack a lens.', code: 'form.lathe(prism)', sound: 'chime', gain: 0.6 },
  { id: 'gulls', head: 'Blend a gull.', code: 'sdf.blend(0.06, ...bird)', sound: 'gull', gain: 0.75 },
  { id: 'path', head: 'Lay a path.', code: 'repeat(stone, path)', sound: 'thud', gain: 0.55 },
] as const;

/** Function names in the accent, the rest in cream. */
const Code = ({ text }: { text: string }) => <>{text.split(/(\.\w+|^\w+(?=\())/).map((p, i) => <span key={i} className={i % 2 ? 'call' : undefined}>{p}</span>)}</>;

function Film({ vertical }: { vertical: boolean }) {
  const sea = (from: number, samples = 24) => (
    <Scene3D lighting="none" samples={samples} look={{ tonemap: 'neutral', ao: 0.7, aoRadius: 0.35, glow: 0.08 }}><World src="worlds/lighthouse.ts" props={{ from, vertical }} /></Scene3D>
  );
  return (
    <>
      <Music score={score} gain={1} />

      <Scene id="hook" duration={4}>
        {sea(0)}
        <Layer className="copy">
          <Motion id="hook-a" className="head" enter="rise" at={0.2}>This lighthouse</Motion>
          <Motion id="hook-b" className="head" enter="rise" at={0.45}>is a text file.</Motion>
        </Layer>
        <Sfx sound="sea" at={0} duration={34} gain={0.4} fadeIn={0.8} fadeOut={2.4} volume={[[0, 1], [4, 0.6], [21, 0.5], [23, 1.1], [28, 0.45], [31, 0.8]]} />
        <Sfx sound="gull" at={1.3} gain={0.5} pan={0.5} />
      </Scene>

      {STEPS.map(({ id, head, code, sound, gain }, i) => (
        <Scene key={id} id={id} duration={2}>
          {sea(4 + i * 2)}
          <Layer className="copy step">
            <Motion id={`${id}-head`} className="head" enter="rise" at={0.05} duration={0.5}>{head}</Motion>
            <Motion id={`${id}-code`} className="code" enter="fade" at={0.12} duration={0.3}><Code text={code} /></Motion>
          </Layer>
          {id === 'railing' ? Array.from({ length: 10 }, (_, k) => <Sfx key={k} sound={sound} at={0.15 + k * 0.125} gain={gain} pitch={5 + (k % 5)} pan={k * 0.16 - 0.72} />)
            : id === 'windows' ? [0.4, 0.56, 0.72, 0.88, 1.04].map((at) => <Sfx key={at} sound={sound} at={at} gain={gain} />)
            : id === 'path' ? [0.3, 0.55, 0.8, 1.05].map((at) => <Sfx key={at} sound={sound} at={at} gain={gain} />)
            : <Sfx sound={sound} at={0.1} gain={gain} duration={id === 'land' ? 1.7 : undefined} />}
        </Scene>
      ))}

      <Scene id="whole" duration={4}>
        {sea(18)}
        <Layer className="copy">
          <Motion id="whole-a" className="head" enter="rise" at={0.15}>38 parts.</Motion>
          <Motion id="whole-b" className="head" enter="rise" at={0.65}>200,000 triangles.</Motion>
          <Motion id="whole-c" className="head" enter="rise" at={1.15}>No 3D software.</Motion>
        </Layer>
      </Scene>

      <Scene id="light" duration={6}>
        {sea(22, 32)}
        <Layer className="copy"><Motion id="light-head" className="head" enter="rise" exit="fade" at={0.3} until={3.2}>Now light it.</Motion></Layer>
        <Sfx sound="wind" at={0} duration={2.6} gain={0.3} />
        <Sfx sound="switch" at={1.93} gain={0.9} pitch={-4} />
        <Sfx sound="foghorn" at={2.9} gain={0.42} pan={-0.5} />
      </Scene>

      <Scene id="end" duration={6} effects={{ vignette: 0.04 }}>
        <Scene3D lighting="none" samples={24} look={{ tonemap: 'neutral', ao: 0.4, aoRadius: 0.3 }}><World src="worlds/mark.ts" props={{ vertical }} /></Scene3D>
        <Layer className="end">
          <Motion id="name" className="name" enter="rise" at={0.55} duration={0.9}>Kiln</Motion>
          <Motion id="what" className="what" enter="rise" at={0.95}>3D models, written as code.<br />Built into KineLume.</Motion>
          <Motion id="by" className="by" enter="fade" at={1.6}>by ZorQelis AI</Motion>
        </Layer>
        <Sfx sound="thud" at={0} gain={0.5} />
        <Sfx sound="gull" at={3.6} gain={0.4} pan={0.6} />
      </Scene>
    </>
  );
}

export default defineVideo<{ vertical: boolean }>({
  width: 1920, height: 1080, fps: 30, theme,
  props: { vertical: false },
  calculate: ({ vertical }) => (vertical ? { width: 1080, height: 1920 } : {}),
  render: (props) => <Film {...props} />,
});
