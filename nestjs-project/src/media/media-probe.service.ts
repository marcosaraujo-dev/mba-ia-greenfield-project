import { execFile } from 'node:child_process';
import { Injectable } from '@nestjs/common';
import { MediaProcessingError } from './media-processing.error';

const PROBE_TIMEOUT_MS = 60_000;
const MAX_BUFFER_BYTES = 10 * 1024 * 1024;

export interface MediaMetadata {
  durationSeconds: number;
  width: number;
  height: number;
  videoCodec: string;
  audioCodec: string | null;
  bitRate: number | null;
}

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
}

interface FfprobeOutput {
  streams?: FfprobeStream[];
  format?: { duration?: string; bit_rate?: string };
}

@Injectable()
export class MediaProbeService {
  async probe(url: string): Promise<MediaMetadata> {
    const raw = await this.runFfprobe(url);
    const output = this.parse(raw);
    const streams = output.streams ?? [];
    const video = streams.find((s) => s.codec_type === 'video');
    if (!video) {
      throw new MediaProcessingError('NO_VIDEO_STREAM');
    }
    const audio = streams.find((s) => s.codec_type === 'audio');
    const duration = Number(output.format?.duration);
    const bitRate = Number(output.format?.bit_rate);
    return {
      durationSeconds: Number.isFinite(duration) ? duration : 0,
      width: video.width ?? 0,
      height: video.height ?? 0,
      videoCodec: video.codec_name ?? 'unknown',
      audioCodec: audio?.codec_name ?? null,
      bitRate: Number.isFinite(bitRate) && bitRate > 0 ? bitRate : null,
    };
  }

  private runFfprobe(url: string): Promise<string> {
    return new Promise((resolve, reject) => {
      execFile(
        'ffprobe',
        [
          '-v',
          'error',
          '-print_format',
          'json',
          '-show_format',
          '-show_streams',
          url,
        ],
        { timeout: PROBE_TIMEOUT_MS, maxBuffer: MAX_BUFFER_BYTES },
        (error, stdout) => {
          if (error) {
            reject(
              new MediaProcessingError('MEDIA_PROBE_FAILED', error.message),
            );
            return;
          }
          resolve(stdout);
        },
      );
    });
  }

  private parse(raw: string): FfprobeOutput {
    try {
      return JSON.parse(raw) as FfprobeOutput;
    } catch {
      throw new MediaProcessingError('MEDIA_PROBE_FAILED', 'saída inválida');
    }
  }
}
