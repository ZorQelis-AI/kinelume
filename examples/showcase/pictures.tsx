// The pictures that hang on the bench: the code of the little clip, and the pieces of its page.
import { Layer } from 'kinelume';

/** The scene that the first plate shows is the one that clip/video.tsx really has. */
const CODE = `<Scene id="morning" duration={3}>
  <Layer className="sky">
    <Motion id="sun" className="sun" />
    <Motion id="title" enter="rise">
      Good morning.
    </Motion>
  </Layer>
  <Scene3D samples={16}>
    <Model src="models/teapot.ts" />
  </Scene3D>
  <Sfx sound="shimmer" at="title.land" />
</Scene>`;

/** Colours the code: tags, attributes and strings, everything else as it is. */
function Code({ text }: { text: string }) {
  const parts = text.split(/(<\/?[A-Z]\w*|\/?>|"[^"]*"|\b\w+(?==))/g);
  return <pre>{parts.map((p, i) => <span key={i} className={/^<\/?[A-Z]|^\/?>$/.test(p) ? 'tag' : p.startsWith('"') ? 'string' : i % 2 ? 'key' : undefined}>{p}</span>)}</pre>;
}

/** The pictures that hang on the bench: plain HTML, photographed once and used as textures. */
export const Pictures = () => (
  <>
    <Layer texture id="code" size={[1920, 1080]} className="code"><Code text={CODE} /></Layer>
    <Layer texture id="sky" size={[1920, 1080]} className="sky" />
    <Layer texture id="sun" size={[740, 740]}><div className="sun" /></Layer>
    <Layer texture id="title" size={[900, 420]}><div className="good">Good<br />morning.</div></Layer>
  </>
);
