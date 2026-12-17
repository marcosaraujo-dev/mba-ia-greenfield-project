import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { MediaProcessingError } from './media-processing.error';

const THUMBNAIL_TIMEOUT_MS = 120_000;
const MAX_SEEK_SECONDS = 5;
const MAX_WIDTH_PX = 640;

@Injectable()
export class ThumbnailService {
  async generate(url: string, durationSeconds: number): Promise<Buffer> {
    const seek = Math.min(MAX_SEEK_SECONDS, durationSeconds / 2);
    const dir = await mkdtemp(join(tmpdir(), 'thumb-'));
    const output = join(dir, 'thumbnail.jpg');
    try {
      await this.runFfmpeg(url, seek, output);
      return await readFile(output);
    } catch (error) {
      if (error instanceof MediaProcessingError) throw error;
      throw new MediaProcessingError('THUMBNAIL_FAILED', String(error));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  private runFfmpeg(url: string, seek: number, output: string): Promise<void> {
    return new Promise((resolve, reject) => {
      execFile(
        'ffmpeg',
        [
          '-v',
          'error',
          '-ss',
          String(seek),
          '-i',
          url,
          '-frames:v',
          '1',
          '-vf',
          `scale='min(${MAX_WIDTH_PX},iw)':-2`,
          '-y',
          output,
        ],
        { timeout: THUMBNAIL_TIMEOUT_MS },
        (error) => {
          if (error) {
            reject(new MediaProcessingError('THUMBNAIL_FAILED', error.message));
            return;
          }
          resolve();
        },
      );
    });
  }
}
