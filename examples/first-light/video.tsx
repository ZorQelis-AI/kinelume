// First Light: 48 seconds, six three.js worlds, no footage. Models: assets/*.py (Blender). Score: audio/score.mjs.
import { Layer, Motion, Music, Scene, Scene3D, Sfx, World, defineVideo, tween } from 'kinelume';
import type { ReactNode } from 'react';
import theme from './theme';
import './style.css';

const COPY = {
  spark: 'It starts with a spark.',
  moves: 'Then something moves.',
  world: 'And a world appears.',
  beats: ['No camera.', 'No footage.', 'Just code.'],
  end: 'Video, written as code.',
  proof: 'Every frame, object and sound in this film was made by code.',
};

/** Words on film: they arrive softly, hold, and leave before the cut. */
const Line = ({ id, at, until, className, children }: { id: string; at: number; until: number; className: string; children: ReactNode }) => (
  <Motion id={id} className={`line ${className}`} enter="blur" exit="fade" at={at} until={until} exitDuration={0.45} animate={{ x: tween(0, 14, { duration: until - at, ease: 'linear' }) }}>{children}</Motion>
);

const LOOK = { tonemap: 'agx' } as const;

export default defineVideo({
  width: 1920, height: 1080, fps: 30, theme,
  render: () => (
    <>
      <Music src="audio/music.wav" gain={0.85} />
      <Sfx src="audio/effects.wav" at={0} gain={0.8} />

      <Scene id="fuse" duration={6}>
        <Scene3D lighting="none" samples={48} look={LOOK}><World src="worlds/fuse.ts" /></Scene3D>
        <Layer className="film"><Line id="spark" at={1.8} until={4.9} className="high-left">{COPY.spark}</Line></Layer>
      </Scene>

      <Scene id="bulb" duration={4}>
        <Scene3D lighting="none" samples={48} look={LOOK}><World src="worlds/bulb.ts" /></Scene3D>
      </Scene>

      <Scene id="train" duration={4}>
        <Scene3D lighting="none" samples={48} look={{ ...LOOK, ao: 0.8, aoRadius: 0.3 }}><World src="worlds/machine.ts" props={{ shot: 0 }} /></Scene3D>
        <Layer className="film"><Line id="moves" at={0.9} until={3.7} className="low-left">{COPY.moves}</Line></Layer>
      </Scene>

      <Scene id="film" duration={4}>
        <Scene3D lighting="none" samples={64} look={{ ...LOOK, ao: 0.8, aoRadius: 0.3 }}><World src="worlds/machine.ts" props={{ shot: 1 }} /></Scene3D>
      </Scene>

      <Scene id="iris" duration={2}>
        <Scene3D lighting="none" samples={40} look={{ ...LOOK, ao: 0.8, aoRadius: 0.3 }}><World src="worlds/iris.ts" /></Scene3D>
      </Scene>

      <Scene id="island" duration={12}>
        <Scene3D lighting="none" samples={32} look={{ ...LOOK, ao: 0.7, aoRadius: 0.25 }}><World src="worlds/island.ts" /></Scene3D>
        <Layer className="film"><Line id="world" at={3.2} until={6.4} className="low-left">{COPY.world}</Line></Layer>
      </Scene>

      <Scene id="orbit" duration={6} transition={{ type: 'fade', duration: 0.5 }}>
        <Scene3D lighting="none" samples={48} look={LOOK}><World src="worlds/orbit.ts" /></Scene3D>
        <Layer className="film">
          <div className="line beats">
            {COPY.beats.map((text, i) => (
              <Motion key={text} id={`beat-${i}`} enter="blur" exit="fade" at={1 + i} duration={0.8} until={5.5} exitDuration={0.4}>{text}</Motion>
            ))}
          </div>
        </Layer>
      </Scene>

      <Scene id="title" duration={10}>
        <Scene3D lighting="none" samples={64} look={LOOK}><World src="worlds/title.ts" /></Scene3D>
        <Layer className="film">
          <Motion id="end" className="end" enter="blur" at={4} duration={1.2}>{COPY.end}</Motion>
          <Motion id="proof" className="proof" enter="fade" at={5} duration={1}>{COPY.proof}</Motion>
        </Layer>
      </Scene>
    </>
  ),
});
