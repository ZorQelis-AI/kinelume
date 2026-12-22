// One file, a hundred films: what a template is. 32 seconds, in both shapes from this one file:
//   kinelume render films/hundred --motion-blur 8
//   kinelume render films/hundred --motion-blur 8 --props '{"vertical":true}' -o films/hundred/out/hundred-9x16.mp4
// The films on the screens are real: clip/video.tsx rendered once for every row of clip/cities.json (make.mjs).
import { Layer, Motion, Music, Scene, Scene3D, Sfx, World, defineVideo } from 'kinelume';
import cities from './clip/cities.json';
import score from './score';
import theme from './theme';
import './style.css';

/** What the batch took on the machine that made these pictures; make.mjs prints it. */
const SECONDS = 152;

const Row = ({ city, time }: { city: string; time: string | null }) => <>{'{ '}<i>"city"</i>{': '}<b>"{city}"</b>{', '}<i>"time"</i>{': '}<b>"{time}"</b>{' }'}</>;

function Film({ vertical }: { vertical: boolean }) {
  const wall = (from: number, samples = 24) => (
    <Scene3D lighting="none" samples={samples} look={{ tonemap: 'neutral', ao: 0.3, aoRadius: 0.2, glow: 0.03 }}><World src="worlds/wall.ts" props={{ from, vertical }} /></Scene3D>
  );
  return (
    <>
      <Music score={score} gain={1} />

      <Scene id="one" duration={4}>
        {wall(0)}
        <Layer className="copy">
          <Motion id="one-a" className="head" enter="rise" at={0.25}>This is</Motion>
          <Motion id="one-b" className="head" enter="rise" at={0.4}>one video.</Motion>
        </Layer>
        <Sfx sound="birds" at={0} duration={4.2} gain={0.6} fadeIn={0.5} fadeOut={0.6} />
      </Scene>

      <Scene id="row" duration={4}>
        {wall(4)}
        <Layer className="copy">
          <Motion id="row-a" className="head" enter="rise" at={0.15}>Change</Motion>
          <Motion id="row-b" className="head" enter="rise" at={0.3}>one line.</Motion>
          <div className="rows">
            {cities.slice(0, 7).map((row, i) => (
              <Motion key={row.city} id={`line-${i}`} className="row" at={i ? 0.5 + i * 0.5 : 0.45} enter={i ? undefined : 'fade'} duration={0.3} until={i === 6 ? undefined : 1 + i * 0.5}><Row {...row} /></Motion>
            ))}
          </div>
        </Layer>
        {[1, 1.5, 2, 2.5, 3, 3.5].map((at, i) => <Sfx key={at} sound="key" at={at - 0.02} gain={0.8} pan={i * 0.1 - 0.25} />)}
      </Scene>

      <Scene id="list" duration={2}>
        {wall(8)}
        <Layer className="copy">
          <Motion id="list-a" className="head" enter="rise" at={0.1}>Or hand it</Motion>
          <Motion id="list-b" className="head" enter="rise" at={0.22}>a list.</Motion>
          <div className="rows"><Motion id="command" className="row" enter="fade" at={0.4} duration={0.3}>kinelume render <i>--batch</i> <b>cities.json</b></Motion></div>
        </Layer>
        {[0.42, 0.5, 0.57, 0.66, 0.73, 0.82, 0.9].map((at) => <Sfx key={at} sound="key" at={at} gain={0.6} />)}
        <Sfx sound="swell" at={0.5} gain={0.5} />
      </Scene>

      <Scene id="hundred" duration={8}>
        {wall(10, 32)}
        <Layer className="over">
          <Motion id="hundred-a" className="head" enter="rise" exit="fade" at={1.9} until={7.7}>100 cities.</Motion>
          <Motion id="hundred-b" className="head" enter="rise" exit="fade" at={2.9} until={7.7}>100 videos.</Motion>
        </Layer>
        <Sfx sound="page" at={0} duration={1.1} gain={0.8} /><Sfx sound="page" at={0.18} duration={0.9} gain={0.5} pitch={5} pan={0.5} /><Sfx sound="page" at={0.3} duration={0.9} gain={0.5} pitch={-4} pan={-0.5} />
      </Scene>

      <Scene id="glide" duration={4}>
        {wall(18, 32)}
        <Sfx sound="whoosh" at={0.1} duration={1.6} gain={0.3} pitch={-5} />
      </Scene>

      <Scene id="time" duration={4}>
        {wall(22)}
        <Layer className="time">
          <Motion id="time-a" className="head" enter="rise" at={0.2}>All of them, in</Motion>
          <Motion id="time-b" className="number" enter="rise" at={0.45} distance={120} duration={0.9}>{SECONDS}<span>s</span></Motion>
          <Motion id="time-c" className="proof" enter="fade" at={0.9}>1080p, 4 s each, one PC, RTX 5060 Ti</Motion>
        </Layer>
        <Sfx sound="thud" at={0.5} gain={0.6} />
      </Scene>

      <Scene id="end" duration={6} transition={{ type: 'wipe', duration: 0.5 }} effects={{ vignette: 0.04 }}>
        <Scene3D lighting="none" samples={24} look={{ tonemap: 'neutral', ao: 0.4, aoRadius: 0.3 }}><World src="worlds/mark.ts" props={{ vertical }} /></Scene3D>
        <Layer className="end">
          <Motion id="name" className="name" enter="rise" at={1.45} duration={0.9}>KineLume</Motion>
          <Motion id="what" className="what" enter="rise" at={1.9}>One file. Every version of it.</Motion>
          <Motion id="by" className="by" enter="fade" at={2.5}>by ZorQelis AI</Motion>
        </Layer>
        <Sfx sound="page" at={0} gain={0.6} />
        <Sfx sound="birds" at={0.6} duration={5.2} gain={0.4} fadeIn={1} fadeOut={1.6} />
      </Scene>
    </>
  );
}

export default defineVideo<{ vertical: boolean }>({
  width: 1920, height: 1080, fps: 30, theme,
  props: { vertical: false },
  calculate: ({ vertical }) => (vertical ? { width: 1080, height: 1920 } : {}),
  render: (props) => <Film {...props} />,
});
