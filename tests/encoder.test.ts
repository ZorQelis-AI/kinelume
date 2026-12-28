// The browser's video encoder can stall without saying so; a render must not wait for it for ever.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answered, encoderConfig, probeEncoder } from '../src/compositor/encode';

const never = () => new Promise<void>(() => {});

test('an encoder that gives nothing is given up on, as an encoding error', async () => {
  await assert.rejects(answered(never(), () => 0, 3, 5), /^Error: EncodingError: the browser's video encoder gave nothing/);
});

test('a slow encoder that keeps giving chunks is waited for', async () => {
  let outputs = 0;
  const busy = setInterval(() => outputs++, 4);
  try {
    // Far longer than the limit of 3 quiet ticks, but never quiet for that long.
    assert.equal(await answered(new Promise<string>((done) => setTimeout(() => done('flushed'), 300)), () => outputs, 6, 10), 'flushed');
  } finally {
    clearInterval(busy);
  }
});

/** Stands in for the browser's encoder; `silent` says which settings it never finishes. */
async function probed(silent: (config: VideoEncoderConfig) => boolean) {
  const browser = globalThis as unknown as Record<string, unknown>;
  browser.VideoFrame = class { close() {} };
  browser.VideoEncoder = class {
    static async isConfigSupported(config: VideoEncoderConfig) { return { supported: true, config }; }
    state = 'configured';
    stuck = false;
    configure(config: VideoEncoderConfig) { this.stuck = silent(config); }
    encode() {}
    flush() { return this.stuck ? never() : Promise.resolve(); }
    close() { this.state = 'closed'; }
  };
  try {
    return await probeEncoder(encoderConfig(64, 64, 30, null));
  } finally {
    delete browser.VideoFrame;
    delete browser.VideoEncoder;
  }
}

// In this order: a stall is remembered for the rest of the page's life.
test('an encoder that answers is used', async () => {
  assert.equal(await probed(() => false), 'hardware');
});

test('an encoder that stops answering in one mode is not used at all', { timeout: 60_000 }, async () => {
  assert.equal(await probed((config) => config.bitrateMode === 'quantizer'), null);
  assert.equal(await probed(() => false), null);
});

test('an encoder that answers, or fails, is passed on as it is', async () => {
  assert.equal(await answered(Promise.resolve(7), () => 0, 3, 5), 7);
  await assert.rejects(answered(Promise.reject(new Error('Flushing error')), () => 0, 3, 5), /Flushing error/);
});
