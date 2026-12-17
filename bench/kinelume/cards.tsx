// Scene "cards": elements that move but do not change.
import { Layer, Motion, Scene, defineTheme, defineVideo, tween } from 'kinelume';
import '../shared/spec.js';
import '../shared/scene.css';
import './font.css';

const { BENCH } = globalThis as any;
const theme = defineTheme({ colors: { bg: '#000000', surface: '#000000', text: '#f4f5fb', muted: '#b4b9d2', accent: '#7c6cff', accent2: '#27d3c3' }, effects: {} });

const enter = (name: string) => {
  const [at, distance] = BENCH.enter[name];
  return { at, animate: { opacity: tween(0, 1, { duration: BENCH.fade, ease: 'outCubic' }), y: tween(distance, 0, { duration: BENCH.move, ease: 'outExpo' }) } };
};

export default defineVideo({
  theme,
  render: () => (
    <Scene id="cards" duration={BENCH.seconds} camera={{ scale: tween(1, BENCH.zoom, { duration: BENCH.seconds, ease: 'linear' }) }}>
      <Layer className="bg">
        <div className="fill" />
        <Motion {...enter('kicker')} className="kicker">QUARTERLY PRODUCT UPDATE</Motion>
        <Motion {...enter('heading')} className="heading">Three things that shipped this season</Motion>
        <Motion {...enter('lead')} className="lead">Faster rendering, calmer workflows and a system that checks itself.</Motion>
        {BENCH.cards.map((card: any, i: number) => (
          <Motion key={card.title} {...enter(`card${i}`)} className={`card card${i}`}>
            <div className="icon" />
            <h2>{card.title}</h2>
            <p>{card.body}</p>
            <span className="tag">{card.tag}</span>
          </Motion>
        ))}
      </Layer>
    </Scene>
  ),
});
