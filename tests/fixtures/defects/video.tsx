// Every element here is wrong on purpose; the checker must report each one.
import { Layer, Motion, Scene, Sfx, defineVideo } from 'kinelume';

export default defineVideo({
  width: 640,
  height: 360,
  fps: 10,
  render: () => (
    <>
      <Scene id="bad" duration={1.5}>
        <Layer>
          <Motion id="faint" style={{ position: 'absolute', left: 60, top: 60, font: '600 40px sans-serif', color: '#15161c' }}>Barely visible</Motion>
          <Motion id="outside" style={{ position: 'absolute', left: 520, top: 150, font: '600 40px sans-serif', whiteSpace: 'nowrap' }}>Leaves the frame</Motion>
          <Motion id="boxed" style={{ position: 'absolute', left: 60, top: 220, width: 100, height: 30, overflow: 'hidden', whiteSpace: 'nowrap', font: '600 24px sans-serif' }}>This text does not fit</Motion>
          <Motion id="tiny" style={{ position: 'absolute', left: 60, top: 280, font: '600 5px sans-serif' }}>Too small to read</Motion>
          <Motion id="lost" at="nowhere.land" style={{ position: 'absolute', left: 300, top: 280 }}>Lost cue</Motion>
          <img src="/project/missing.png" style={{ position: 'absolute', left: 300, top: 60, width: 40, height: 40 }} />
          <img src="https://example.com/remote.png" style={{ position: 'absolute', left: 350, top: 60, width: 40, height: 40 }} />
        </Layer>
        <Sfx sound="click" at="also.missing" />
      </Scene>
    </>
  ),
});
