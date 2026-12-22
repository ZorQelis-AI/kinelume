// KineLume starter: three scenes, one idea each, 18 seconds. Edit `content`, then: check, sheet, render.
// To change the whole look, copy another direction's theme.ts and style.css over this folder's
// (see ../directions). The class names below are the shared vocabulary every direction styles.
import { Backdrop, Layer, Motion, Music, Scene, Sfx, Stagger, Words, defineVideo, tween } from 'kinelume';
import { ARC, flat, theme } from './theme';
import './style.css';

// A short name can go much bigger: in style.css set `.title { --title-size: 320px; }` (about 0.5 x size px per character must fit in 1700 px).
const content = {
  label: 'Introducing',
  name: 'Northlight',
  tagline: 'One sentence that says what it does.',
  heading: 'Three reasons it matters.',
  points: [
    { title: 'First reason', text: 'One short sentence with a concrete fact.' },
    { title: 'Second reason', text: 'One short sentence with a concrete fact.' },
    { title: 'Third reason', text: 'One short sentence with a concrete fact.' },
  ],
  closing: 'Say the one thing to remember.',
  command: 'where to go next',
};

export default defineVideo({
  theme,
  render: () => (
    <>
      {/* Outside any Scene, so it plays for the whole video. A bar is 2 s at 120 bpm. */}
      {/* A draft that KineLume writes for this theme. For the finished film write its own score: references/sound.md. */}
      <Music style="cinematic" arc={ARC} gain={0.8} />

      <Scene id="title" duration={6}>
        <Backdrop type="gradient" colors={flat} />
        <Layer className="page page-title">
          <Motion enter="reveal" at={0.4} duration={0.7} className="label">{content.label}</Motion>
          <Motion id="name" enter="reveal" at={1.0} duration={0.9} animate={{ y: tween(50, 0, { duration: 0.9, ease: 'outExpo' }) }} className="title">{content.name}</Motion>
          <Motion enter="rise" at="name.land" duration={0.6} distance={24} className="lede">{content.tagline}</Motion>
        </Layer>
        <Sfx sound="whoosh" at={0.3} gain={0.5} />
        <Sfx sound="boom" at="name.enter+0.3" gain={0.8} />
      </Scene>

      <Scene id="points" duration={8} transition={{ type: 'wipe', duration: 0.6 }}>
        <Backdrop type="gradient" colors={flat} />
        <Layer className="page">
          <Motion enter="reveal" at={0.3} duration={0.6} className="label">{content.label}</Motion>
          <Words className="display" text={content.heading} at={0.5} step={0.08} />
          <div className="points">
            <Stagger at={1.4} step={0.45}>
              {content.points.map((point, i) => (
                <Motion key={point.title} id={`point-${i + 1}`} enter="rise" duration={0.7} distance={40} className="point">
                  <span className="n">{String(i + 1).padStart(2, '0')}</span>
                  <div><h3>{point.title}</h3><p>{point.text}</p></div>
                </Motion>
              ))}
            </Stagger>
          </div>
        </Layer>
        <Sfx sound="whoosh" at="points.start" gain={0.45} />
        <Sfx sound="click" at="point-1.enter+0.15" gain={0.6} />
        <Sfx sound="click" at="point-2.enter+0.15" gain={0.6} />
        <Sfx sound="click" at="point-3.enter+0.15" gain={0.6} />
      </Scene>

      <Scene id="close" duration={4} transition={{ type: 'push', duration: 0.6 }}>
        <Backdrop type="gradient" colors={flat} />
        <Layer className="page">
          <Words className="display" text={content.closing} at={0.5} step={0.08} />
          <Motion id="go" enter="rise" at={1.8} duration={0.6} distance={24} className="cta">{content.command}</Motion>
        </Layer>
        <Sfx sound="stinger" at="close.start+0.3" gain={0.7} />
        <Sfx sound="click" at="go.enter+0.1" gain={0.5} />
      </Scene>
    </>
  ),
});
