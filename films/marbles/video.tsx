// An instrument played by falling marbles, for tall screens. 30 seconds:
//   kinelume render films/marbles --motion-blur 8
// tune.ts is the whole thing: the notes, where each bar stands, and how a marble gets from one to the next. The world
// draws it, score.ts sounds it (node --import tsx films/marbles/score.ts, once after a change).
import { Layer, Motion, Music, Scene, Scene3D, Sfx, World, defineVideo } from 'kinelume';
import theme from './theme';
import './style.css';

const machine = (from: number, samples = 24) => (
  <Scene3D lighting="none" samples={samples} look={{ tonemap: 'neutral', ao: 0.45, aoRadius: 0.3, glow: 0.07 }}><World src="worlds/machine.ts" props={{ from }} /></Scene3D>
);

export default defineVideo({
  width: 1080, height: 1920, fps: 30, theme,
  render: () => (
    <>
      <Music src="audio/canon.m4a" gain={1} />

      <Scene id="one" duration={4.5}>
        {machine(0)}
        <Layer className="copy">
          <Motion id="one-a" className="head plate" enter="rise" exit="fade" at={0.1} until={4.1}>This song</Motion>
          <Motion id="one-b" className="head plate" enter="rise" exit="fade" at={0.25} until={4.1}>is a text file.</Motion>
        </Layer>
      </Scene>
      <Scene id="melody" duration={4}>
        {machine(4.5)}
        <Layer className="copy"><Motion id="melody-line" className="head plate" enter="rise" exit="fade" at={0} until={3.4}>One marble.</Motion></Layer>
      </Scene>
      <Scene id="canon" duration={8}>
        {machine(8.5)}
        <Layer className="copy"><Motion id="canon-line" className="head plate" enter="rise" exit="fade" at={0.5} until={4.4}>Now drop more.</Motion></Layer>
      </Scene>
      <Scene id="dark" duration={8}>
        {machine(16.5, 32)}
        <Layer className="copy light">
          <Motion id="dark-a" className="head" enter="rise" at={4}>Every bounce</Motion>
          <Motion id="dark-b" className="head" enter="rise" at={4.2}>is code.</Motion>
        </Layer>
      </Scene>

      <Scene id="end" duration={5.5} effects={{ vignette: 0.04 }}>
        <Scene3D lighting="none" samples={24} look={{ tonemap: 'neutral', ao: 0.4, aoRadius: 0.3 }}><World src="worlds/mark.ts" props={{ vertical: true }} /></Scene3D>
        <Layer className="end">
          <Motion id="name" className="name" enter="rise" at={0.55} duration={0.9}>KineLume</Motion>
          <Motion id="what" className="what" enter="rise" at={0.95}>Pictures, 3D and sound,<br />written as code.</Motion>
          <Motion id="by" className="by" enter="fade" at={1.5}>by ZorQelis AI</Motion>
        </Layer>
        <Sfx sound="impact" at={0} gain={0.35} />
      </Scene>
    </>
  ),
});
