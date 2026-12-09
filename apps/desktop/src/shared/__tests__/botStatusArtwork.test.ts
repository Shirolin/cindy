import { describe, expect, it } from 'vitest';

import {
  normalizeBotStatusArtwork,
  parseBotStatusArtwork,
  serializeBotStatusArtwork,
} from '../botStatusArtwork';

const managed = (fill: string) => `cindy-media://blobs/${fill.repeat(64)}.png`;

describe('bot status artwork column', () => {
  it('keeps managed portraits for known statuses only', () => {
    const raw = JSON.stringify({
      running: managed('a'),
      idle: managed('b'),
      archived: managed('c'),
      done: 'https://example.com/x.png',
    });
    expect(parseBotStatusArtwork(raw)).toEqual({ running: managed('a'), idle: managed('b') });
  });

  it('treats an empty, broken or foreign value as "no portraits"', () => {
    expect(parseBotStatusArtwork('')).toEqual({});
    expect(parseBotStatusArtwork('not json')).toEqual({});
    expect(parseBotStatusArtwork('[]')).toEqual({});
    expect(normalizeBotStatusArtwork(null)).toEqual({});
    expect(normalizeBotStatusArtwork({ running: 42 })).toEqual({});
  });

  it('serializes back to the empty column when nothing is left', () => {
    expect(serializeBotStatusArtwork({})).toBe('');
    expect(parseBotStatusArtwork(serializeBotStatusArtwork({ done: managed('d') }))).toEqual({
      done: managed('d'),
    });
  });

  it('round-trips a valid packId alongside managed status URLs and drops invalid packIds', () => {
    const combined = { packId: 'black-cat-buddy', idle: managed('a') };
    const serialized = serializeBotStatusArtwork(combined);
    expect(parseBotStatusArtwork(serialized)).toEqual(combined);
    expect(parseBotStatusArtwork(serializeBotStatusArtwork({ packId: 'solo-pack' }))).toEqual({
      packId: 'solo-pack',
    });

    const invalidPackRaw = JSON.stringify({
      packId: '../escape',
      running: managed('b'),
    });
    expect(parseBotStatusArtwork(invalidPackRaw)).toEqual({ running: managed('b') });
    expect(normalizeBotStatusArtwork({ packId: 'CON' })).toEqual({});
    expect(normalizeBotStatusArtwork({ packId: 'UpperCase' })).toEqual({});
    expect(serializeBotStatusArtwork({ packId: 'invalid_pack!' })).toBe('');
  });
});
