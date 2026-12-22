// The little clip that the bench makes: a sun, two words and a teapot. It is a complete KineLume video of its own;
// make.mjs renders it by day and by night, in three shapes, for the film strip and the screens of the big film.
import { Layer, Model, Motion, Scene, Scene3D, Sfx, camera, defineTheme, defineVideo, keys, tween, useVideo } from 'kinelume';
import './style.css';

type Props = { evening: boolean; shape: 'wide' | 'tall' | 'square' };
const SIZE = { wide: [1920, 1080], tall: [1080, 1920], square: [1440, 1440] } as const;
/** Where the pot stands: the camera looks past it, so that it lands right of the words, or below them. */
const VIEW = { wide: [-0.74, 0.9, 5.7], tall: [0, 1.62, 8.2], square: [0, 1.04, 6.4] } as const;

function Morning({ evening, shape }: Props) {
  const { width, height } = useVideo();
  const [x, y, radius] = VIEW[shape];
  return (
    <Scene id="morning" duration={3}>
      <Layer className={`sky ${evening ? 'evening' : ''} ${shape}`}>
        <Motion id="sun" className="sun" animate={{ y: tween(height * 0.42, 0, { duration: 1.6, ease: 'outCubic' }) }} />
        <Motion id="title" className="title" enter="rise" at={0.5} duration={0.9} distance={90}>Good<br />{evening ? 'evening.' : 'morning.'}</Motion>
      </Layer>
      <Scene3D samples={16} ground={0} lighting="soft" camera={camera.orbit({ radius, height: 0.9, target: [x, y, 0], fov: width > height ? 26 : 30 })}>
        <Model src="models/teapot.ts" rotation={[0, tween(-62, -18, { duration: 3, ease: 'outCubic' }), 0]} position={[0, keys([0, -0.5], [0.9, 0, 'outBack']), 0]} />
      </Scene3D>
      <Sfx sound="shimmer" at="title.land" />
    </Scene>
  );
}

export default defineVideo<Props>({
  props: { evening: false, shape: 'wide' },
  calculate: ({ shape }) => ({ width: SIZE[shape][0], height: SIZE[shape][1] }),
  theme: defineTheme({ name: 'morning', effects: { grain: 0.015, vignette: 0 }, lighting: 'soft' }),
  render: (props) => <Morning {...props} />,
});
