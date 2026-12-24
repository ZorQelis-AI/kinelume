// Twice Fired. A clay figure, itself a small kiln, carries the last fire up a mountain. 113 seconds.
//   kinelume render films/twice-fired --motion-blur 4 --scale 2        (4K)
// Everything seen is a Kiln model or worked out by a shader; everything heard but the voice is KineLume's own sound.
import { Bus, Layer, Motion, Music, Scene, Scene3D, Sfx, Voice, World, defineVideo } from 'kinelume';
import score from './score';
import { LIT, MOMENTS as M, SHOTS, start, STEPS, type ShotName } from './story';
import theme from './theme';
import './style.css';

/** Her lines, and the second each begins. */
const LINES: [file: string, at: number][] = [
  ['died', 2.5], ['made', start('born') + 3.4], ['ember', start('ember') + 0.35], ['up', M.up - 0.15], ['far', start('far') + 2.0], ['things', start('hall') + 1.7], ['broke', start('broke') + 3.4], ['clay', start('broke') + 4.75],
  ['got', M.stands + 0.1], ['doesnt', M.stands + 1.35], ['asked', start('arrive') + 1.5], ['saw', start('answer') + 2.5], ['once', start('morning') + 1.7], ['twice', start('morning') + 5.6],
];
const FOOT = { brick: ['step', 0.5, 3], ash: ['crunch', 0.34, -5], stone: ['step', 0.7, 5], snow: ['crunch', 0.62, 0] } as const;
const LOOK: Partial<Record<ShotName, object>> = { night: { ao: 0 }, answer: { ao: 0 }, far: { ao: 0.3, aoRadius: 0.4 }, hall: { aoRadius: 0.3 }, fall: { aoRadius: 0.3 }, broke: { aoRadius: 0.2 } };
/** Each place has its own light, and is graded a little further into it. */
const GRADE: Partial<Record<ShotName, object>> = {
  night: { contrast: 0.08, lift: [0, 0.002, 0.008] }, hall: { contrast: 0.12, gain: [0.97, 1, 1.01] }, fall: { contrast: 0.12, gain: [0.97, 1, 1.01] }, broke: { contrast: 0.2, saturation: 0.08 }, far: { contrast: 0.08, vibrance: 0.1 }, near: { contrast: 0.08, vibrance: 0.1 }, morning: { contrast: 0.06, highlights: -0.15, vibrance: 0.12 },
};
const FADES: Partial<Record<ShotName, { type: 'fade'; duration: number }>> = { born: { type: 'fade', duration: 0.9 }, far: { type: 'fade', duration: 0.7 }, climb: { type: 'fade', duration: 0.8 }, morning: { type: 'fade', duration: 2 }, title: { type: 'fade', duration: 1.4 } };

function Film() {
  return (
    <>
      <Music score={score} gain={1.1} duck={{ amount: 0.5, carve: true, release: 0.6 }} />
      <Bus name="far" fx={[{ type: 'lowpass', hz: 5200 }, 'hall']} gain={0.9} />
      <Bus name="world" fx={[{ type: 'highpass', hz: 32 }, { type: 'compressor', threshold: -14, ratio: 2.5 }]} duck={0.25} />
      {LINES.map(([file, at]) => <Voice key={file} src={`voice/${file}.wav`} at={at} gain={0.95} fx="narrator" />)}

      {/* The air of each place. */}
      <Sfx sound="wind" at={0} duration={start('born') + 0.6} gain={0.42} fadeIn={1.2} fadeOut={1} bus="world" />
      <Sfx sound="fire" at={0} duration={M.out + 0.2} gain={0.5} volume={[[0, 0.9], [1.1, 0.7], [1.7, 0.9], [3.1, 0]]} bus="far" />
      <Sfx sound="fire" at={start('born') - 0.4} duration={15.6} gain={0.75} fadeIn={0.8} fadeOut={1.2} volume={[[0, 1], [8, 0.75], [11, 0.4], [15, 0.35]]} bus="world" />
      <Sfx sound="wind" at={start('far') - 0.4} duration={12.6} gain={0.7} fadeIn={0.7} fadeOut={0.7} seed={4} pitch={-3} bus="world" />
      <Sfx sound="flap" at={start('far')} duration={6} gain={0.22} pan={0.5} bus="far" />
      <Sfx sound="flap" at={start('near')} duration={6} gain={0.5} volume={[[0, 0.35], [3, 1], [6, 0.8]]} pan={0.35} bus="world" />
      <Sfx sound="air" at={start('hall')} duration={24} gain={0.6} fadeIn={0.4} fadeOut={1.5} bus="world" />
      <Sfx sound="drip" at={start('hall') + 0.9} gain={0.35} pan={-0.6} bus="far" /><Sfx sound="drip" at={start('broke') + 1.3} gain={0.4} pan={0.7} bus="far" /><Sfx sound="drip" at={start('broke') + 6.0} gain={0.3} pan={-0.5} seed={3} bus="far" />
      <Sfx sound="wind" at={start('climb') - 0.5} duration={9.9} gain={0.95} fadeIn={0.8} fadeOut={0.9} seed={7} bus="world" />
      <Sfx sound="wind" at={start('arrive') - 0.2} duration={12} gain={0.4} fadeIn={0.5} fadeOut={2} seed={9} bus="world" />
      <Sfx sound="birds" at={start('morning') + 3.5} duration={9} gain={0.2} fadeIn={2.5} fadeOut={2} bus="far" />
      <Sfx sound="air" at={start('morning')} duration={12} gain={0.4} fadeIn={2} fadeOut={2} bus="world" />

      {/* What happens. */}
      <Sfx sound="spark" at={M.out - 0.5} gain={0.3} bus="far" />
      <Sfx sound="creak" at={M.eyes - 0.1} gain={0.4} pitch={-5} bus="world" />
      <Sfx sound="clank" at={start('ember') + 0.2} gain={0.16} pitch={7} pan={0.4} bus="world" /><Sfx sound="clank" at={M.given + 0.1} gain={0.13} pitch={10} pan={0.3} bus="world" />
      <Sfx sound="ignite" at={M.given - 0.05} gain={0.32} pitch={9} bus="world" />
      <Sfx sound="rumble" at={start('hall') + 2.6} duration={4.0} gain={0.7} fadeIn={0.6} fadeOut={0.3} bus="world" />
      <Sfx sound="rubble" at={M.trickle} duration={3.0} gain={0.3} fadeIn={0.2} fadeOut={0.4} pan={0.3} bus="world" />
      <Sfx sound="shatter" at={M.burst - 0.02} gain={1} bus="world" /><Sfx sound="boom" at={M.burst} gain={0.9} bus="world" />
      {/* Slowed with the picture: the same break, three octaves down, then time comes back. */}
      <Sfx sound="rumble" at={M.slow - 0.2} duration={3.1} gain={0.8} fadeIn={0.5} fadeOut={0.4} pitch={-7} fx={{ type: 'lowpass', hz: [[0, 900], [0.7, 160], [2.4, 160], [3.1, 1500]] }} bus="world" />
      <Sfx sound="heartbeat" at={M.slow + 0.5} gain={0.6} pitch={-3} bus="world" /><Sfx sound="heartbeat" at={M.slow + 1.75} gain={0.7} pitch={-3} bus="world" />
      <Sfx sound="rubble" at={start('fall') + 4.3} duration={2.6} gain={1} fadeIn={0.4} fadeOut={0.02} bus="world" /><Sfx sound="shatter" at={start('fall') + 5.2} gain={0.7} seed={4} pitch={-4} bus="world" /><Sfx sound="impact" at={start('broke') - 0.12} gain={1} bus="world" />
      <Sfx sound="rubble" at={start('broke') + 0.1} duration={2.2} gain={0.22} fadeOut={2} pan={0.4} bus="far" />
      <Sfx sound="crunch" at={M.crack} gain={0.55} pitch={6} bus="world" /><Sfx sound="creak" at={M.crack + 0.08} gain={0.35} pitch={4} bus="world" /><Sfx sound="crunch" at={M.crack + 1.0} gain={0.4} pitch={8} bus="world" />
      {[-1.4, 0.1, 1.45, 2.6, 3.6].map((t, i) => <Sfx key={t} sound="heartbeat" at={M.light + t} gain={0.3 + i * 0.1} bus="world" />)}
      <Sfx sound="fire" at={M.light} duration={5.6} gain={0.32} fadeIn={1.6} fadeOut={0.8} bus="world" />
      <Sfx sound="crunch" at={start('broke') + 7.4} gain={0.5} pitch={-3} bus="world" /><Sfx sound="crunch" at={start('broke') + 8.4} gain={0.6} pitch={-4} bus="world" /><Sfx sound="rubble" at={start('broke') + 8.3} duration={1.4} gain={0.3} fadeOut={0.8} bus="world" />
      <Sfx sound="thud" at={M.slip} gain={0.5} bus="world" />
      <Sfx sound="crunch" at={start('sit') + 1.6} gain={0.6} pitch={-3} bus="world" />
      <Sfx sound="rumble" at={M.takes - 2.4} duration={2.4} gain={0.8} fadeIn={2} fadeOut={0.02} bus="world" />
      <Sfx sound="ignite" at={M.takes - 0.06} gain={0.8} bus="world" /><Sfx sound="boom" at={M.takes} gain={0.75} pitch={-3} bus="world" />
      <Sfx sound="fire" at={M.takes} duration={start('morning') + 1.4 - M.takes} gain={1} fadeIn={0.2} fadeOut={2} volume={[[0, 0.75], [0.8, 1.05], [3.4, 0.9], [4.2, 0.6], [12, 0.45]]} bus="world" />
      {LIT.slice(1).map((t, i) => <Sfx key={t} sound="ignite" at={start('answer') + t} gain={0.6 - i * 0.065} pan={[-0.6, 0.35, -0.7, 0.8, 0, -0.8, 0.9][i]} pitch={-i * 0.7} bus="far" />)}
      <Sfx sound="chime" at={M.wakes} gain={0.16} pitch={5} bus="far" />
      {STEPS.map(([t, side, on], i) => <Sfx key={`${on}${t}`} sound={FOOT[on][0]} at={t} gain={FOOT[on][1] * (t >= start('far') && t < start('near') ? 0.35 : 1)} pitch={FOOT[on][2] + (i % 3) - 1} pan={side * 0.12} seed={i} bus="world" />)}

      {SHOTS.map(([id, of, seconds]) => (
        <Scene key={id} id={id} duration={seconds} transition={FADES[id]} effects={{ grade: GRADE[id] }}>
          <Scene3D lighting="none" samples={id === 'morning' ? 64 : ['fall', 'broke', 'arrive', 'sit'].includes(id) ? 48 : 32} look={{ tonemap: 'agx', ao: 0.5, aoRadius: 0.12, glow: 0.1, streak: 0.12, ...LOOK[id] }}><World src={`worlds/${of}.ts`} props={{ shot: id }} /></Scene3D>
          {id === 'title' ? (
            <Layer className="end">
              <Motion id="credit" className="credit" enter="fade" at={3.4} duration={1.2}>Modelled, animated, scored and cut as code</Motion>
              <Motion id="made" className="made" enter="fade" at={4.0} duration={1.2}>Made with KineLume by ZorQelis AI</Motion>
              <Motion id="voice" className="made small" enter="fade" at={4.4} duration={1.2}>Voice: Kokoro</Motion>
            </Layer>
          ) : null}
        </Scene>
      ))}
    </>
  );
}
export default defineVideo({ width: 1920, height: 1080, fps: 24, theme, render: () => <Film /> });
