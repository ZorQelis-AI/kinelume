// Every recipe in one short video, so each is checked and rendered. Copy the pieces you need.
import { Backdrop, Group, Instances, Layer, Mesh, Motion, Scene, Scene3D, Words, camera, defineVideo, keys, material, shape, spin, tween } from 'kinelume';
import { theme, flat } from '../starter/theme';
import '../starter/style.css';
import './recipes.css';
import { Bars, CodeWindow, Mark, Terminal, roundedPolygon, typingSeconds, type Seg, type TerminalLine } from './recipes';

const code: Seg[][] = [
  [['<', 'tok-dim'], ['Scene', 'tok-tag'], [' id', 'tok-attr'], ['=', 'tok-dim'], ['"intro"', 'tok-str'], ['>', 'tok-dim']],
  [['  <', 'tok-dim'], ['Motion', 'tok-tag'], [' enter', 'tok-attr'], ['=', 'tok-dim'], ['"rise"', 'tok-str'], ['>', 'tok-dim']],
  [['    Hello'], ],
  [['  </', 'tok-dim'], ['Motion', 'tok-tag'], ['>', 'tok-dim']],
  [['</', 'tok-dim'], ['Scene', 'tok-tag'], ['>', 'tok-dim']],
];
const typed = 1 + typingSeconds(code);

const terminal: TerminalLine[] = [
  { text: '$ kinelume check video.tsx', tone: 'prompt', at: 1 },
  { text: 'ERROR   contrast  1.1:1, aim for 4.5:1', tone: 'error', at: 2 },
  { text: '        fix: darken what is behind it', tone: 'dim', at: 2.6 },
  { text: '$ kinelume check video.tsx', tone: 'prompt', at: 3.6 },
  { text: '0 errors, 0 other findings.', tone: 'ok', at: 4.4 },
];

const PLAY = roundedPolygon([[-0.82, -1.0], [-0.82, 1.0], [1.12, 0]], 0.26);

export default defineVideo({
  theme,
  render: () => (
    <>
      <Scene id="live" duration={6}>
        <Backdrop type="gradient" colors={flat} />
        <Layer className="fill">
          <div className="scene-head">
            <Motion enter="reveal" at={0.3} duration={0.6} className="label">Live recipes</Motion>
            <Words className="display" text="Typed code, terminal." at={0.5} step={0.08} />
          </div>
          <Terminal lines={terminal} enter="rise" at={0.6} duration={0.8} distance={36} />
          <CodeWindow file="video.tsx" lines={code} from={1} enter="rise" at={0.6} duration={0.8} distance={36} />
          <Motion enter="pop" at={typed + 0.3} duration={0.5} className="cta" style={{ position: 'absolute', left: 1000, top: 830 }}>Checked</Motion>
        </Layer>
      </Scene>

      <Scene id="chart" duration={6} transition={{ type: 'wipe', duration: 0.6 }}>
        <Backdrop type="gradient" colors={flat} />
        <Layer className="fill">
          <div className="scene-head">
            <Motion enter="reveal" at={0.3} duration={0.6} className="label">Chart</Motion>
            <Words className="display" text="Real numbers, to scale." at={0.5} step={0.08} />
          </div>
          <Bars rows={[{ name: 'Ours', value: 4.9, lead: true }, { name: 'Other A', value: 10.7 }, { name: 'Other B', value: 17.8 }]} at={1.2} unit=" s" />
        </Layer>
      </Scene>

      <Scene id="shot" duration={6} transition={{ type: 'wipe', duration: 0.6 }}>
        <Backdrop type="gradient" colors={flat} />
        {/* A texture layer holds plain HTML for a 3D screen; Motion inside it would not appear on the device. */}
        <Layer id="screen" texture size={[640, 480]} className="screen">
          <div className="screen-top"><span>timeline</span><span>00:12</span></div>
          <div className="screen-title">Launch film</div>
          <div className="screen-lanes">
            <div className="screen-lane"><b style={{ left: '4%', width: '30%', background: '#101113' }} /><b style={{ left: '40%', width: '26%', background: theme.colors.accent }} /></div>
            <div className="screen-lane"><b style={{ left: '12%', width: '44%', background: theme.colors.accent }} /></div>
            <div className="screen-lane"><b style={{ left: '0%', width: '64%', background: '#101113' }} /></div>
          </div>
        </Layer>
        {/* Product shot: matte objects, a ground that catches shadows, a slow orbit with a little depth of field. */}
        <Scene3D
          camera={camera.orbit({ radius: 12, height: keys([0, 2.4], [6, 1.0, 'inOutCubic']), azimuth: tween(-28, 18, { duration: 6, ease: 'inOutCubic' }), fov: 30, aperture: 0.05, target: [-1.35, -0.2, 0] })}
          samples={8}
          ground={-1.75}
        >
          <Mesh geo={shape.cylinder(1.5, 0.4, 0.08)} material={material.matte(theme.colors.surface)} position={[1.5, -1.55, 0]} />
          <Group position={[1.5, keys([0, 3], [1.2, -0.1, 'outExpo']), 0]} scale={1.15} rotation={[0, keys([0, -70], [1.4, -22, 'outExpo'], [6, 26, 'inOutCubic']), 0]}>
            <Mesh geo={shape.extrude(PLAY, 0.6)} material={material.matte(theme.colors.text)} position={[0.12, 0, 0]} />
          </Group>
          <Instances geo={shape.box(0.13, 0.13, 0.13, { radius: 0.02 })} material={material.matte(theme.colors.accent)} count={48} layout="ring" spacing={2.2} wave={0.18} position={[1.5, -1.55, 0]} rotation={[0, spin(8), 0]} />
          <Group position={[-1.1, keys([0, 3], [1.5, -0.75, 'outExpo']), 1.0]} scale={0.82} rotation={[0, tween(32, 16, { duration: 3, ease: 'outExpo' }), 0]}>
            <Mesh geo={shape.box(3.3, 2.5, 0.22, { radius: 0.16, bevel: 0.07 })} material={material.matte('#101113')} />
            <Mesh geo={shape.plane(3.08, 2.28, 0.1)} material={material.screen('screen')} position={[0, 0, 0.113]} />
          </Group>
        </Scene3D>
        <Layer className="fill">
          <div className="scene-copy">
            <Motion enter="reveal" at={0.7} duration={0.6} className="label">3D</Motion>
            <Words className="display" text="Model, light, film." at={0.85} step={0.08} />
          </div>
          <Motion enter="pop" at={1.4} duration={0.9} style={{ position: 'absolute', right: 120, top: 120 }}><Mark size={120} disc={theme.colors.accent} cut={theme.colors.bg} /></Motion>
        </Layer>
      </Scene>
    </>
  ),
});
