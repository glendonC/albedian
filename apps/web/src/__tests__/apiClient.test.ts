import { describe, expect, it } from 'vitest';
import { SourceAssetSchema } from '@albedian/contracts';
import { buildSessionFromDiscoveredMedia, type DiscoveredMediaItem } from '../services/apiClient';

// discover-fetch-away-one: the listing these items came from is gone from the service and the web (PLATFORM's
// discover-route-away-one); a session built from a discovered capture still keeps what discovery probed and guesses
// nothing. Synthetic items only: invented ids and hashes, with no capture time, place or camera unless a case says so.
const hashOf = (n: number) => n.toString(16).padStart(64, '0');

function stillItem(fps: number | null): DiscoveredMediaItem {
  return {
    id: 'still', title: 'Still', filename: 'still.png', sha256: hashOf(7), mediaKind: 'image', width: 640,
    height: 480, durationSec: 0, fps, videoCodec: 'none', capturedAtUTC: null, latDeg: null, lonDeg: null,
    cameraModel: null, urls: { origUrl: '/media/still.png', v1Url: '', v2Url: '' },
  };
}

describe('discovered media keeps what discovery probed and guesses nothing', () => {
  it('gives a still no frame rate and a clip its probed rate, each in a contract-valid asset', () => {
    const clipItem: DiscoveredMediaItem = { ...stillItem(null), id: 'clip', filename: 'clip.mov', mediaKind: 'video', fps: 29.97, durationSec: 12.5 };
    const clip = buildSessionFromDiscoveredMedia(clipItem);
    expect(SourceAssetSchema.parse(clip.sourceAsset)).toMatchObject({ fpsNumerator: 29970, fpsDenominator: 1000, durationMs: 12500 });
    // A still given a rate (ffprobe's image2 default of 25 fps) still has none
    const stillAsset = SourceAssetSchema.parse(buildSessionFromDiscoveredMedia(stillItem(25)).sourceAsset);
    expect(stillAsset.durationMs).toBe(0);
    expect(stillAsset).not.toHaveProperty('fpsNumerator');
    expect(stillAsset).not.toHaveProperty('fpsDenominator');
  });

  it('refuses to build a clip without a frame rate', () => {
    const clip: DiscoveredMediaItem = { ...stillItem(null), id: 'clip', filename: 'clip.mov', mediaKind: 'video', durationSec: 4 };
    expect(() => buildSessionFromDiscoveredMedia(clip)).toThrow(/frame rate/);
  });

  it('cites only the recorded creationdate for a capture time, never the file-written creation_time', () => {
    // A synthetic capture time; discovery takes a capture time only from the recorded tag
    const timed: DiscoveredMediaItem = { ...stillItem(null), capturedAtUTC: '2031-08-30T03:01:00Z' };
    const asset = SourceAssetSchema.parse(buildSessionFromDiscoveredMedia(timed).sourceAsset);
    expect(asset.metadataSources?.capturedAtUTC).toEqual({ container: 'quicktime', tags: ['com.apple.quicktime.creationdate'] });
    // Without a capture time, no source is cited for one
    expect(buildSessionFromDiscoveredMedia(stillItem(null)).sourceAsset?.metadataSources?.capturedAtUTC).toBeUndefined();
  });
});
