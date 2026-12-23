export type MediaFailureReason =
  | 'MEDIA_PROBE_FAILED'
  | 'NO_VIDEO_STREAM'
  | 'THUMBNAIL_FAILED';

export class MediaProcessingError extends Error {
  constructor(
    public readonly reason: MediaFailureReason,
    message?: string,
  ) {
    super(message ?? reason);
    this.name = 'MediaProcessingError';
  }
}
