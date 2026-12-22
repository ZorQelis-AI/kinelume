// One moment of the bench without words, for posters and documents (brand/images/make.mjs asks for them):
//   kinelume still examples/showcase/stills.tsx --at 0 --props '{"second":19.4,"width":1600,"height":1200}'
import { Layer, Scene, Scene3D, World, defineVideo } from 'kinelume';
import theme from './theme';
import { Pictures } from './pictures';
import './style.css';

export default defineVideo<{ second: number; width: number; height: number }>({
  props: { second: 19.4, width: 1920, height: 1080 },
  theme,
  calculate: ({ width, height }) => ({ width, height }),
  render: ({ second, width, height }) => (
    <Scene id="still" duration={1}>
      <Scene3D lighting="none" samples={64} look={{ tonemap: 'neutral', ao: 0.55, aoRadius: 0.35 }}><World src="worlds/bench.ts" props={{ from: second, vertical: height > width }} /></Scene3D>
      <Pictures />
      <Layer />
    </Scene>
  ),
});
