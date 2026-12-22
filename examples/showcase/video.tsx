// The bench: KineLume's architecture, told as a machine. 48 seconds, in both shapes from this one file:
//   kinelume render examples/showcase --motion-blur 4
//   kinelume render examples/showcase --motion-blur 4 --props '{"vertical":true}' -o examples/showcase/out/showcase-9x16.mp4
// Every object is a Kiln model (models/), every word is HTML, every sound is synthesised. See STORYBOARD.md.
import { Layer, Motion, Music, Scene, Scene3D, Sfx, Words, World, defineVideo, useVideo } from 'kinelume';
import { Pictures } from './pictures';
import score from './score';
import theme from './theme';
import './style.css';

const COPY = {
  lamp: 'Every frame starts as code.',
  write: [['Write', 'the scene.'], 'React says what. CSS says how it looks.'],
  photograph: [['Photograph', 'it once.'], 'Chrome draws each element one time. After that, it only moves.'],
  kiln: [['Fire', 'the models.'], 'Kiln is KineLume’s own 3D modeler. Its models are code too.'],
  compose: [['Line', 'everything up.'], 'The GPU does the moving.'],
  change: ['Change one scene.', 'Render one scene.'],
  formats: ['One file.', 'Every shape.'],
  speed: ['10 seconds of video.', 'Rendered in', '3.8'],
  proof: '1080p30, median of four runs, RTX 5060 Ti',
  end: ['Video, written as code.', 'Now with Kiln, its own 3D modeler.', 'by ZorQelis AI'],
} as const;

/** A headline, on one line where there is room for it, and the line under it. */
function Copy({ id, head, line, at = 0.35, until }: { id: string; head: readonly string[]; line: string; at?: number; until?: number }) {
  const { width, height } = useVideo();
  const rows = width > height ? [head.join(' ')] : head;
  return (
    <Layer className="copy left">
      {rows.map((text, i) => <Motion key={text} id={i ? `${id}-${i}` : id} className="head" enter="rise" exit={until ? 'fade' : undefined} at={at + i * 0.12} until={until} exitDuration={0.3}>{text}</Motion>)}
      <Motion id={`${id}-line`} className="line" enter="rise" exit={until ? 'fade' : undefined} at={at + 0.3} until={until} exitDuration={0.3}>{line}</Motion>
    </Layer>
  );
}

function Film({ vertical }: { vertical: boolean }) {
  const { width } = useVideo();
  const bench = (from: number, samples = 24) => (
    <Scene3D lighting="none" samples={samples} look={{ tonemap: 'neutral', ao: 0.55, aoRadius: 0.35 }}><World src="worlds/bench.ts" props={{ from, vertical }} /></Scene3D>
  );
  return (
    <>
      <Music score={score} gain={0.95} />

      <Scene id="lamp" duration={4}>
        {bench(0)}<Pictures />
        <Layer className="copy left"><Words id="hook" text={COPY.lamp} className="head" at={0.25} step={0.07} until={3.7} exit="fade" exitDuration={0.3} /></Layer>
        <Sfx sound="switch" at={0.44} gain={0.9} />
        <Sfx sound="hum" at={0.5} duration={3.6} gain={0.16} fadeIn={0.4} />
      </Scene>

      <Scene id="write" duration={6}>
        {bench(4)}<Pictures />
        <Copy id="write-head" head={COPY.write[0]} line={COPY.write[1]} />
        {Array.from({ length: 12 }, (_, i) => <Sfx key={i} sound="key" at={0.5 + i * 0.125 + (i % 3) * 0.012} gain={0.95} pan={(i % 5) * 0.14 - 0.28} />)}
      </Scene>

      <Scene id="photograph" duration={6}>
        {bench(10)}<Pictures />
        <Copy id="photo-head" head={COPY.photograph[0]} line={COPY.photograph[1]} />
        <Sfx sound="ratchet" at={1.9} gain={0.5} pan={-0.3} />
        {[2.9, 3.5, 4.1].map((at, i) => <Sfx key={at} sound="shutter" at={at} gain={0.9} pan={i * 0.4 - 0.4} />)}
      </Scene>

      <Scene id="kiln" duration={8}>
        {bench(16)}<Pictures />
        <Copy id="kiln-head" head={COPY.kiln[0]} line={COPY.kiln[1]} />
        <Sfx sound="clank" at={0.95} gain={0.5} pitch={-7} />
        <Sfx sound="fire" at={1} duration={6.4} gain={0.75} fadeIn={0.8} fadeOut={1.4} />
        <Sfx sound="clank" at={5.2} gain={0.3} pitch={12} pan={0.2} />
      </Scene>

      <Scene id="compose" duration={6}>
        {bench(24)}<Pictures />
        <Copy id="compose-head" head={COPY.compose[0]} line={COPY.compose[1]} at={0.1} until={2.6} />
        {[1.4, 2.2, 3].map((at, i) => <Sfx key={at} sound="ratchet" at={at} gain={0.4} pitch={i * 3} />)}
        <Sfx sound="switch" at={3.95} gain={0.8} />
      </Scene>

      <Scene id="change" duration={4}>
        {bench(30)}
        <Layer className="copy center">
          <Motion id="change-a" className="head" enter="rise" at={0.2}>{COPY.change[0]}</Motion>
          <Motion id="change-b" className="head" enter="rise" at={1.5}>{COPY.change[1]}</Motion>
        </Layer>
        <Sfx sound="page" at={1.5} gain={0.7} />
        <Sfx sound="switch" at={2.9} gain={0.7} pitch={4} />
      </Scene>

      <Scene id="formats" duration={4}>
        {bench(34)}
        <Layer className="copy center"><Motion id="formats-head" className="head" enter="rise" at={0.2}>{COPY.formats[0]}{vertical ? <br /> : ' '}{COPY.formats[1]}</Motion></Layer>
        {[0, 1, 2].map((k) => <Sfx key={k} sound="knock" at={0.35 + k * 0.35} gain={0.75} pitch={k * 3} />)}
      </Scene>

      <Scene id="speed" duration={4} transition={{ type: 'wipe', duration: 0.5 }}>
        <Layer className="speed">
          <Motion id="ten" className="head" enter="rise" at={0.35}>{vertical ? <>10 seconds<br />of video.</> : COPY.speed[0]}</Motion>
          <Motion id="in" className="head" enter="rise" at={0.85}>{COPY.speed[1]}</Motion>
          <Motion id="seconds" className="number" enter="rise" at={1} distance={width / 8} duration={0.9}>{COPY.speed[2]}<span>s</span></Motion>
          <Motion id="proof" className="proof" enter="fade" at={0.9} duration={0.5}>{COPY.proof}</Motion>
        </Layer>
        <Sfx sound="page" at={0} gain={0.7} pitch={-5} />
        <Sfx sound="thud" at="seconds.enter+0.2" gain={0.7} />
      </Scene>

      <Scene id="mark" duration={6}>
        <Scene3D lighting="none" samples={24} look={{ tonemap: 'neutral', ao: 0.4, aoRadius: 0.3 }}><World src="worlds/mark.ts" props={{ vertical }} /></Scene3D>
        <Layer className="end">
          <Motion id="name" className="name" enter="rise" at={1.45} duration={0.9}>KineLume</Motion>
          <Motion id="promise" className="promise" enter="rise" at={1.9}>{COPY.end[0]}<br />{COPY.end[1]}</Motion>
          <Motion id="by" className="by" enter="fade" at={2.5}>{COPY.end[2]}</Motion>
        </Layer>
        <Sfx sound="switch" at={0.4} gain={0.8} />
        <Sfx sound="hum" at={0.5} duration={5} gain={0.1} fadeIn={0.4} fadeOut={2} />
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
