// Scene "live": the content changes on every frame.
import { Layer, Live, Scene, defineTheme, defineVideo, tween } from 'kinelume';
import '../shared/spec.js';
import '../shared/scene.css';
import './font.css';

const { BENCH } = globalThis as any;
const theme = defineTheme({ colors: { bg: '#000000', surface: '#000000', text: '#f4f5fb', muted: '#b4b9d2', accent: '#7c6cff', accent2: '#27d3c3' }, effects: {} });

export default defineVideo({
  theme,
  render: () => (
    <Scene id="live" duration={BENCH.seconds} camera={{ scale: tween(1, BENCH.zoom, { duration: BENCH.seconds, ease: 'linear' }) }}>
      <Layer className="bg">
        <div className="fill" />
        <div className="kicker">LIVE METRICS</div>
        <div className="heading">Events processed this quarter</div>
        <Live>
          {({ time }) => {
            const v = BENCH.live(time);
            return (
              <>
                <div className="total">{v.total}</div>
                <div className="bars">
                  {v.bars.map((bar: any, i: number) => (
                    <div className="slot" key={i}><span className="value">{bar.label}</span><div className="bar" style={{ height: bar.height }} /></div>
                  ))}
                </div>
                <div className="track"><div className="progress" style={{ width: `${v.progress}%` }} /></div>
              </>
            );
          }}
        </Live>
      </Layer>
    </Scene>
  ),
});
