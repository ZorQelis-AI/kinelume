// KineLume's pictures: the README's, the covers of the two films and the social cards, each a frame of this video.
//   node brand/images/make.mjs        writes them all to brand/images/out
import { Layer, Scene, Scene3D, World, asset, defineTheme, defineVideo } from 'kinelume';
import type { ReactNode } from 'react';
import { colours, mark } from '../mark';
import './style.css';

export const SIZES = {
  hero: [2400, 960], architecture: [2400, 880], films: [2400, 1040], social: [1280, 640],
  'cover-showcase-wide': [1920, 1080], 'cover-showcase-tall': [1080, 1920], 'cover-lighthouse-wide': [1920, 1080], 'cover-lighthouse-tall': [1080, 1920],
  'cover-twice-fired-wide': [1920, 1080], 'cover-last-letter-wide': [1920, 1080],
  'card-announce': [1080, 1350], 'card-kiln': [1080, 1350], 'card-code': [1080, 1350], 'card-speed': [1080, 1350],
  avatar: [1024, 1024], 'avatar-light': [1024, 1024],
} as const;
export type Name = keyof typeof SIZES;

const Logo = ({ className, dark = false }: { className?: string; dark?: boolean }) => (
  <svg className={className} viewBox="18 10 70 80"><path d={mark.body} fill={dark ? colours.porcelain : colours.ink} /><path d={mark.beam} fill={colours.flare} /></svg>
);
/** The name with the mark as its K, set in type. */
const Name = ({ dark = false }: { dark?: boolean }) => <div className={`wordmark ${dark ? 'dark' : ''}`}><Logo dark={dark} /><span>ineLume</span></div>;

const Mark3D = ({ vertical = false }: { vertical?: boolean }) => (
  <Scene3D lighting="none" samples={64} look={{ tonemap: 'neutral', ao: 0.4, aoRadius: 0.3 }}><World src="worlds/mark.ts" props={{ vertical, still: true }} /></Scene3D>
);
const Lighthouse = ({ second, vertical = false }: { second: number; vertical?: boolean }) => (
  <Scene3D lighting="none" samples={64} look={{ tonemap: 'neutral', ao: 0.7, aoRadius: 0.35, glow: 0.08 }}><World src="worlds/lighthouse.ts" props={{ from: second, vertical }} /></Scene3D>
);

/** The way of a video through KineLume, as a strip of film. */
const STATIONS = [
  ['write', 'Write', 'React says what is there and when. CSS says how it looks.'],
  ['photograph', 'Photograph', 'Chrome lays the page out and draws each element once.'],
  ['kiln', 'Kiln', '3D models are built from TypeScript, with no other program.'],
  ['compose', 'Compose', 'The GPU moves the photographs, adds 3D, light and focus.'],
  ['cache', 'Cache', 'Finished scenes are kept. A change renders one scene.'],
  ['deliver', 'Deliver', 'MP4, MOV, WebM, GIF or PNG, in any shape, with sound.'],
] as const;

const CODE = [['<Scene id="morning" duration={3}>', 0], ['<Motion id="sun" className="sun" />', 1], ['<Motion enter="rise">', 1], ['Good morning.', 2], ['</Motion>', 1], ['<Model src="models/teapot.ts" />', 1], ['</Scene>', 0]] as const;

const PICTURES: Record<Name, () => ReactNode> = {
  hero: () => <><Mark3D /><Layer className="hero"><h1>KineLume</h1><p>Video, written as code.</p></Layer></>,
  social: () => <><Mark3D /><Layer className="hero small"><h1>KineLume</h1><p>Video, written as code.</p></Layer></>,
  architecture: () => (
    <Layer className="architecture">
      <div className="strip">
        <div className="holes" />
        <div className="frames">{STATIONS.map(([id]) => <img key={id} src={asset(`assets/${id}.jpg`)} />)}</div>
        <div className="holes" />
      </div>
      <div className="captions">{STATIONS.map(([id, name, text]) => <div key={id}><h2>{name}</h2><p>{text}</p></div>)}</div>
    </Layer>
  ),
  films: () => <Layer className="films">{(['astra', 'descent', 'first-light', 'showcase'] as const).map((name) => <img key={name} className={name} src={asset(`assets/film-${name}.jpg`)} />)}</Layer>,
  'cover-showcase-wide': () => <Layer className="cover"><img className="full" src={asset('assets/cover-wide.jpg')} /><div className="title"><Name /><p>Video, written as code.</p></div></Layer>,
  'cover-showcase-tall': () => <Layer className="cover tall"><img className="full" src={asset('assets/cover-tall.jpg')} /><div className="title"><Name /><p>Video, written as code.</p></div></Layer>,
  'cover-lighthouse-wide': () => <><Lighthouse second={2.9} /><Layer className="night"><h1>This lighthouse<br />is a text file.</h1></Layer></>,
  'cover-lighthouse-tall': () => <><Lighthouse second={3.0} vertical /><Layer className="night tall"><h1>This lighthouse<br />is a text file.</h1></Layer></>,
  'cover-twice-fired-wide': () => <Layer className="cover fired"><img className="full" src={asset('assets/film-twice-fired.jpg')} /><h1>Twice<br />Fired</h1></Layer>,
  'cover-last-letter-wide': () => <Layer className="cover letter"><img className="full" src={asset('assets/film-last-letter.jpg')} /></Layer>,
  'card-announce': () => <><Mark3D vertical /><Layer className="card"><h1>KineLume 0.5</h1><p>Video, written as code. Now with Kiln, its own 3D modeler.</p><footer>by ZorQelis AI</footer></Layer></>,
  'card-kiln': () => <><Lighthouse second={24.6} vertical /><Layer className="card night"><h1>3D models,<br />written as code.</h1><footer>Kiln, in KineLume</footer></Layer></>,
  'card-code': () => (
    <Layer className="card code">
      <pre>{CODE.map(([text, depth]) => <div key={text} style={{ paddingLeft: `${depth * 1.2}em` }}>{text.split(/(<\/?[A-Z]\w*|\/?>|"[^"]*")/g).map((p, i) => <span key={i} className={p.startsWith('"') ? 'string' : i % 2 ? 'tag' : undefined}>{p}</span>)}</div>)}</pre>
      <img src={asset('assets/morning.jpg')} />
      <h1>The code. The picture.</h1>
    </Layer>
  ),
  'card-speed': () => <Layer className="card speed"><h1>10 seconds<br />of video.<br />Rendered in</h1><b>3.9<i>s</i></b><p>KineLume 0.5, 1080p. Median of three rounds on an RTX 5060 Ti.</p></Layer>,
  avatar: () => <Layer className="avatar"><Logo dark /></Layer>,
  'avatar-light': () => <Layer className="avatar light"><Logo /></Layer>,
};

export default defineVideo<{ name: Name }>({
  props: { name: 'hero' },
  calculate: ({ name }) => ({ width: SIZES[name][0], height: SIZES[name][1] }),
  theme: defineTheme({
    name: 'pictures',
    colors: { bg: colours.porcelain, surface: colours.white, text: colours.ink, muted: colours.slate, accent: colours.flare, accent2: colours.ink },
    effects: { grain: 0, vignette: 0, bloom: 0 },
  }),
  render: ({ name }) => <Scene id="picture" duration={1}>{PICTURES[name]()}</Scene>,
});
