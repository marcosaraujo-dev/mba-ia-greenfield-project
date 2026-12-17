export const VIDEO_PROCESSING_QUEUE = 'video-processing';
export const PROCESS_VIDEO_JOB = 'process-video';
// BullMQ rejeita ':' em ids customizados, por isso o separador é '-'.
export const processVideoJobId = (videoId: string): string =>
  `${PROCESS_VIDEO_JOB}-${videoId}`;
