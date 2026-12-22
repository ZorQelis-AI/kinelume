// One object, modelled in code (models/mug.ts), in a daylight world (worlds/stage.ts), in both shapes from this file:
//   kinelume render video.tsx --motion-blur 4 -o out/wide.mp4
//   kinelume render video.tsx --motion-blur 4 -o out/tall.mp4 --props '{"vertical":true}'
import { Layer, Motion, Music, Scene, Scene3D, Sfx, World, defineTheme, defineVideo } from 'kinelume';
import './style.css';

const content = { head: ['A mug,', 'written as code.'], line: 'One text file. No 3D software.' };
const GROUND = '#f1eee7';

export default defineVideo<{ vertical: boolean }>({
  props: { vertical: false },
  calculate: ({ vertical }) => (vertical ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 }),
  theme: defineTheme({
    name: 'daylight',
    colors: { bg: GROUND, text: '#16202c', muted: '#4b5563', accent: '#1f3a5f' },
    effects: { grain: 0.018, vignette: 0.03, bloom: 0 },
    sound: { bpm: 120, root: 45, tone: 'soft' },
  }),
  render: ({ vertical }) => (
    <>
      <Music style="cinematic" arc={[[0, 0.35], [0.5, 0.6], [1, 0.25]]} gain={0.8} />
      <Scene id="mug" duration={6}>
        <Scene3D lighting="none" samples={24} look={{ ao: 0.5, aoRadius: 0.2 }}><World src="worlds/stage.ts" props={{ ground: GROUND, vertical }} /></Scene3D>
        <Layer className="copy">
          {content.head.map((text, i) => <Motion key={text} id={`head-${i}`} className="head" enter="rise" at={0.4 + i * 0.15}>{text}</Motion>)}
          <Motion id="line" className="line" enter="rise" at={1}>{content.line}</Motion>
        </Layer>
        <Sfx sound="whoosh" at={0.1} gain={0.4} />
        <Sfx sound="shimmer" at="line.enter" gain={0.45} />
      </Scene>
    </>
  ),
});
