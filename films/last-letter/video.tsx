// "The Last Letter": 55 seconds, ten shots. Every picture is modelled with Kiln, painted by KineLume (`look.ink`, `look.paint`)
// and moved by the footfalls in story.ts, which are also what one hears; score.ts has the piano.
//   kinelume render films/last-letter --motion-blur 4
import { Layer, Motion, Music, Scene, Scene3D, Sfx, World, defineVideo } from 'kinelume';
import type { ReactNode } from 'react';
import theme from './theme';
import { DRAWING, Drawing, ENVELOPE, Envelope } from './crayon';
import score from './score';
import { MOMENTS, STEPS, seconds, start, type Shot } from './story';
import './style.css';

const LOOK = { tonemap: 'neutral', ink: 0.88, inkWidth: 1.7, inkColor: '#2b211b', inkReach: 34, paint: 0.52, ao: 0.6, aoRadius: 0.3, glow: 0.07, paper: '#f1e8d6' } as const;

/** One shot: a place, and what lies on top of the picture. */
function Take({ shot, world, samples = 48, papers = [], look = {}, effects, children }: { shot: Shot; world: string; samples?: number; effects?: { vignette: number }; papers?: ('envelope' | 'drawing')[]; look?: object; children?: ReactNode }) {
  return (
    <Scene id={shot} duration={seconds(shot)} effects={effects}>
      {papers.includes('envelope') && <Layer id="envelope" texture size={[...ENVELOPE]}><Envelope /></Layer>}
      {papers.includes('drawing') && <Layer id="drawing" texture size={[...DRAWING]}><Drawing /></Layer>}
      <Scene3D id={`${shot}-3d`} lighting="none" samples={samples} look={{ ...LOOK, ...look }}><World src={`worlds/${world}.ts`} props={{ shot }} /></Scene3D>
      {children}
    </Scene>
  );
}

/** What his walking sounds like: the boot when it lands, and the knee that creaks while the other leg swings. */
function Walk({ shot, gain = 1, from = -0.3, to = 0.3, snow }: { shot: Shot; gain?: number; from?: number; to?: number; snow?: [number, number] }) {
  const list = STEPS[shot]!.filter(({ at }) => at > 0.02 && at < seconds(shot) - 0.1), length = seconds(shot);
  return <>{list.flatMap(({ at, foot }, i) => {
    const pan = from + ((to - from) * at) / length, deep = snow && at > snow[0] && at < snow[1], seed = i + (foot === 'L' ? 1 : 4);
    return [
      <Sfx key={`s${i}`} sound={deep ? 'crunch' : 'step'} at={at} gain={(deep ? 0.75 : 0.55) * gain} pan={pan} seed={seed} pitch={foot === 'L' ? 0 : -1.5} />,
      at > 0.45 ? <Sfx key={`c${i}`} sound="creak" at={at - 0.42} duration={0.4} gain={0.6 * gain} pan={pan} seed={seed} pitch={foot === 'L' ? 2 : -2} /> : null,
    ];
  })}</>;
}

const { routine, seasons, gate, nest, stuck, step } = MOMENTS;
export default defineVideo({
  width: 1920, height: 1080, fps: 30, theme,
  render: () => (
    <>
      <Music score={score} gain={0.72} />
      {/* The land, under everything: grass, the birds of the morning, and the crickets once it is dark. */}
      <Sfx sound="grass" at={0.6} duration={start('end') - 0.6} gain={0.34} fadeIn={2} fadeOut={1.5} volume={[[0, 0.9], [13, 0.9], [14, 0.5], [17, 1], [22, 1.1], [23.5, 0.25], [27, 0.3], [28.5, 0.9], [33, 0.6], [36, 0.7], [40, 0.35], [47, 0.4], [54, 0.6]]} />
      <Sfx sound="birds" at={1.4} duration={14.5} gain={0.3} fadeIn={2} fadeOut={2} volume={[[0, 1], [11, 1], [12.4, 0.4]]} /><Sfx sound="birds" at={27.2} duration={10.6} gain={0.28} fadeIn={1.2} fadeOut={1.8} />
      <Sfx sound="wind" at={start('seasons') + seasons.winter} duration={5} gain={0.34} fadeIn={1.2} fadeOut={1.4} /><Sfx sound="night" at={start('stuck') + 1.8} duration={start('end') - start('stuck') - 1.8} gain={0.26} fadeIn={1.6} fadeOut={1.6} />

      <Take shot="road" world="road">
        <Layer><Motion className="ground" enter="fade" exit="fade" at={1.3} duration={0.9} until={3.9} exitDuration={0.6} /></Layer>
        <Layer className="title"><Motion id="title-ink" className="name ink" enter="fade" exit="fade" at={0.12} duration={0.5} until={1.75} exitDuration={0.7}>The Last Letter</Motion></Layer>
        <Layer className="title"><Motion id="title" className="name" enter="fade" exit="fade" at={1.05} duration={0.7} until={3.75} exitDuration={0.5}>The Last Letter</Motion></Layer>
        <Walk shot="road" gain={0.3} from={0.05} to={0.05} />
      </Take>
      <Take shot="meet" world="road"><Walk shot="meet" gain={0.9} from={0.1} to={0.1} /></Take>
      <Take shot="routine" world="routine" papers={['envelope']}>
        <Walk shot="routine" from={-0.4} to={0.4} />
        <Sfx sound="creak" at={routine.peer - 0.05} duration={0.55} gain={0.55} pitch={-4} pan={-0.15} seed={9} />
        <Sfx sound="switch" at={routine.flap} gain={0.16} pan={-0.25} pitch={5} /><Sfx sound="page" at={routine.flap + 0.32} gain={0.26} pan={-0.25} /><Sfx sound="thud" at={routine.shut} gain={0.22} pan={-0.25} pitch={8} />
        <Sfx sound="creak" at={routine.touch - 0.4} duration={0.36} gain={0.5} pitch={4} pan={-0.1} seed={12} /><Sfx sound="tick" at={routine.touch} gain={0.4} pan={-0.05} pitch={-8} />
      </Take>
      <Take shot="letter" world="letter" papers={['envelope']} look={{ paint: 0.3 }}>
        <Sfx sound="page" at={0.05} gain={0.3} pitch={-2} /><Sfx sound="page" at={1.0} duration={0.8} gain={0.12} pitch={-6} pan={0.25} />
      </Take>
      <Take shot="seasons" world="seasons">
        <Walk shot="seasons" snow={[seasons.winter + 0.5, seasons.thaw + 1]} from={-0.1} to={0.1} />
        <Sfx sound="whoosh" at={seasons.autumn + 0.1} duration={1.5} gain={0.2} pan={0.4} pitch={-5} /><Sfx sound="whoosh" at={seasons.winter + 0.1} duration={1.6} gain={0.2} pan={0.4} pitch={-7} /><Sfx sound="whoosh" at={seasons.thaw + 0.1} duration={1.5} gain={0.16} pan={0.4} pitch={-3} />
        <Sfx sound="key" at={seasons.snap} gain={0.7} pitch={-7} /><Sfx sound="whoosh" at={seasons.snap} duration={0.3} gain={0.22} pitch={6} />
        <Sfx sound="creak" at={seasons.chain - 0.6} duration={0.55} gain={0.6} pitch={-5} seed={7} /><Sfx sound="ratchet" at={seasons.chain + 0.1} gain={0.36} pan={0.15} /><Sfx sound="ratchet" at={seasons.fitted - 0.12} gain={0.44} pitch={-3} /><Sfx sound="click" at={seasons.fitted + 0.14} gain={0.4} pitch={-6} />
        <Sfx sound="thud" at={seasons.lost + 0.48} gain={0.3} pan={0.05} pitch={3} /><Sfx sound="creak" at={seasons.lid - 0.5} duration={0.45} gain={0.55} pitch={-3} seed={8} /><Sfx sound="clank" at={seasons.lid + 0.05} gain={0.12} pitch={9} pan={0.2} /><Sfx sound="clank" at={seasons.clap} gain={0.34} pitch={4} />
        {[11.2, 11.75, 12.05, 12.7].map((at, i) => <Sfx key={at} sound="drip" at={at} gain={0.2} pan={i * 0.3 - 0.5} seed={i} />)}
      </Take>
      <Take shot="gate" world="garden" papers={['envelope']}>
        <Walk shot="gate" from={-0.4} to={-0.1} />
        <Sfx sound="creak" at={gate.look} duration={0.5} gain={0.5} pitch={-3} seed={3} pan={-0.1} /><Sfx sound="tick" at={gate.open - 0.12} gain={0.4} pitch={-10} pan={0.1} /><Sfx sound="creak" at={gate.open - 0.05} duration={0.5} gain={0.75} pitch={7} seed={5} pan={0.1} /><Sfx sound="clank" at={gate.open + 0.33} gain={0.12} pitch={2} pan={0.05} />
      </Take>
      <Take shot="nest" world="garden" papers={['envelope']} samples={64}>
        <Sfx sound="chirp" at={nest.chirp} gain={0.6} seed={2} /><Sfx sound="chirp" at={nest.again} gain={0.5} seed={5} pitch={-1} />
      </Take>
      <Take shot="stuck" world="garden" papers={['envelope', 'drawing']}>
        {[0, 0.09, 0.27, 0.5, 0.62].map((at) => <Sfx key={at} sound="tick" at={stuck.dim + at} gain={0.24} pitch={-9} seed={Math.round(at * 100)} pan={-0.1} />)}
        <Sfx sound="creak" at={stuck.look - 0.05} duration={0.75} gain={0.55} pitch={-6} seed={4} pan={-0.1} /><Sfx sound="page" at={stuck.open} duration={0.7} gain={0.42} />
      </Take>
      <Take shot="drawing" world="letter" papers={['drawing']} look={{ paint: 0.3 }}>
        <Sfx sound="page" at={0.02} duration={0.6} gain={0.3} pitch={-2} />
      </Take>
      <Take shot="step" world="garden" papers={['drawing']} effects={{ vignette: 0.3 }}>
        <Sfx sound="creak" at={step.sit} duration={0.9} gain={0.65} pitch={-6} seed={6} /><Sfx sound="thud" at={step.sat - 0.12} gain={0.26} pitch={-2} /><Sfx sound="creak" at={step.rise + 0.2} duration={0.8} gain={0.35} pitch={-1} seed={11} />
        <Sfx sound="hum" at={step.rise} duration={5} gain={0.09} fadeIn={2.4} fadeOut={1.6} pitch={12} /><Sfx sound="page" at={step.bird - 0.6} duration={0.55} gain={0.2} pitch={9} pan={0.25} /><Sfx sound="chirp" at={step.bird + 0.55} gain={0.45} seed={3} pan={0.03} />
      </Take>
    </>
  ),
});
