import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { detectTailorAudio, TAILOR_AUDIO_MIN_BYTES } from '../src/lib/tailorAudio';

function filled(length: number, head: number[]) {
  const buffer = Buffer.alloc(length, 7);
  head.forEach((byte, index) => {
    buffer[index] = byte;
  });
  return buffer;
}

describe('detectTailorAudio', () => {
  it('accepts a webm, ogg, wav, mp4, or mp3 recording', () => {
    assert.equal(detectTailorAudio(filled(900, [0x1a, 0x45, 0xdf, 0xa3]))?.mime, 'audio/webm');
    const ogg = filled(900, []);
    ogg.write('OggS', 0, 'ascii');
    assert.equal(detectTailorAudio(ogg)?.mime, 'audio/ogg');
    const wav = filled(900, []);
    wav.write('RIFF', 0, 'ascii');
    wav.write('WAVE', 8, 'ascii');
    assert.equal(detectTailorAudio(wav)?.mime, 'audio/wav');
    const mp4 = filled(900, []);
    mp4.write('ftyp', 4, 'ascii');
    assert.equal(detectTailorAudio(mp4)?.mime, 'audio/mp4');
    const mp3 = filled(900, []);
    mp3.write('ID3', 0, 'ascii');
    assert.equal(detectTailorAudio(mp3)?.mime, 'audio/mpeg');
  });

  it('rejects a short clip, a huge clip, and a photo', () => {
    assert.equal(detectTailorAudio(filled(TAILOR_AUDIO_MIN_BYTES - 1, [0x1a, 0x45, 0xdf, 0xa3])), null);
    assert.equal(detectTailorAudio(filled(8 * 1024 * 1024 + 1, [0x1a, 0x45, 0xdf, 0xa3])), null);
    assert.equal(detectTailorAudio(filled(900, [0xff, 0xd8, 0xff])), null);
  });
});
