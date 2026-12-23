import { VideoStatus } from './entities/video.entity';
import { toPanelStatus } from './video-panel-status.util';

describe('toPanelStatus', () => {
  const published = new Date();

  it.each([
    [VideoStatus.DRAFT, null, 'draft'],
    [VideoStatus.READY, null, 'draft'],
    [VideoStatus.PROCESSING, null, 'processing'],
    [VideoStatus.ERROR, null, 'error'],
    [VideoStatus.READY, published, 'published'],
    // published_at tem precedência sobre qualquer status
    [VideoStatus.ERROR, published, 'published'],
    [VideoStatus.PROCESSING, published, 'published'],
  ])('status %s with published_at %p is %s', (status, published_at, label) => {
    expect(toPanelStatus({ status, published_at })).toBe(label);
  });
});
