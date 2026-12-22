// The template: one file that makes a film for any city.
//   kinelume render films/hundred/clip --batch films/hundred/clip/cities.json -o "films/hundred/out/{index}-{city}.mp4"
import { Layer, Motion, Scene, defineTheme, defineVideo, tween } from 'kinelume';
import { landscape, seeded, type Kind } from './land';
import './style.css';

export interface City { city: string; time: string | null; land: Kind }

/** Papers: sky above, sky at the horizon, sun, far, mid, near, ink. */
const PAPERS = {
  apricot: ['#ffb27a', '#ffe7c7', '#ff4f1f', '#f0925c', '#b9502f', '#5a1f1d', '#4a1512'],
  rose: ['#f6a198', '#ffe1d2', '#fff6e0', '#dd7276', '#9b3a55', '#451932', '#3d1029'],
  ice: ['#a4d0e4', '#f4f5ec', '#ff7440', '#7fb4cf', '#4180a3', '#173d56', '#0f2f45'],
  gold: ['#ffcb52', '#fff0b8', '#ffffff', '#f0a22f', '#bd6716', '#5b2c0b', '#4b2307'],
  leaf: ['#bfe0a4', '#fcf7da', '#f6512a', '#8dc07e', '#3f8a5a', '#154636', '#0e3527'],
  dusk: ['#1c2d57', '#f58d5a', '#ffe7a8', '#77507a', '#3e3060', '#151a35', '#fff0dc'],
  red: ['#e8412a', '#ffb581', '#fff0cf', '#bb2d26', '#781820', '#310a14', '#fff0dc'],
  sand: ['#f3d6a6', '#fff7e4', '#ec5f24', '#dfaf72', '#ad7038', '#55341e', '#432510'],
  sea: ['#6cc6b8', '#f8f3d6', '#ff6535', '#47a294', '#1a716f', '#08393e', '#052d31'],
} as const;
type PaperName = keyof typeof PAPERS;
const SUITS: Record<Kind, PaperName[]> = {
  dunes: ['sand', 'red', 'gold', 'apricot'], skyline: ['dusk', 'rose', 'apricot', 'ice', 'gold'], peaks: ['ice', 'rose', 'dusk', 'apricot'], coast: ['sea', 'apricot', 'rose', 'gold'],
  savanna: ['gold', 'red', 'sand', 'apricot'], pines: ['ice', 'dusk', 'leaf', 'rose'], hills: ['leaf', 'gold', 'rose', 'sand'], palms: ['sea', 'leaf', 'red', 'apricot'],
};

function Film({ city, time, land }: City) {
  const r = seeded(city), [top, low, sun, far, mid, near, ink] = PAPERS[SUITS[land][Math.floor(r(0, SUITS[land].length))]!];
  const paper = landscape(land, r);
  // Long names get smaller letters: the longest word fills the line at most.
  const size = Math.min(210, 1560 / Math.max(...city.split(' ').map((w) => w.length)));
  const sheet = (id: string, y: number, from: number, at: number, d: string, fill: string, extra?: string, light?: string) => (
    <Motion id={id} className="sheet" style={{ top: y }} at={0} animate={{ y: tween(from, 0, { at, duration: 1.3, ease: 'outQuart' }) }}>
      <svg viewBox="0 0 1080 1100"><path d={d} fill={fill} />{extra && <path d={extra} fill={light} />}</svg>
    </Motion>
  );
  return (
    <Scene id="morning" duration={4}>
      <Layer style={{ background: `linear-gradient(${top}, ${low} 62%)` }}>
        {time && <Motion id="sun" className="sun" style={{ left: paper.sunX - 190, top: 800, background: sun }} animate={{ y: tween(560, 0, { at: 0.2, duration: 1.8, ease: 'outQuart' }) }} />}
      </Layer>
      <Layer style={{ color: ink }}>
        {sheet('far', 820, 240, 0, paper.far, far, paper.snow, low)}
        {sheet('mid', 820, 420, 0.06, paper.mid, mid, paper.glints ?? paper.windows, paper.glints ? sun : low)}
        {sheet('near', 820, 560, 0.12, paper.near, near)}
        <div className="words">
          <Motion id="city" className="city" style={{ fontSize: size }} enter="rise" at={0.35}>{city}</Motion>
          <Motion id="time" className="time" enter="rise" at={0.5}>{time ? <>Sunrise <b>{time}</b></> : 'No sunrise today'}</Motion>
        </div>
        <Motion id="date" className="date" enter="fade" at={0.9}>1 January 2027</Motion>
      </Layer>
    </Scene>
  );
}

export default defineVideo<City & Record<string, unknown>>({
  width: 1080, height: 1920, fps: 30,
  theme: defineTheme({ name: 'paper', motion: { duration: 0.8, ease: 'outExpo', distance: 60 }, effects: { grain: 0, vignette: 0 } }),
  props: { city: 'Jaipur', time: '07:16', land: 'dunes' },
  render: (props) => <Film {...props} />,
});
