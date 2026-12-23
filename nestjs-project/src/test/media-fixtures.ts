import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export interface MediaFixtures {
  dir: string;
  videoWithAudio: string;
  videoWithoutAudio: string;
  shortVideo: string;
  audioOnly: string;
  notMedia: string;
  corruptedVideo: string;
  cleanup: () => Promise<void>;
}

async function ffmpeg(args: string[]): Promise<void> {
  await run('ffmpeg', ['-v', 'error', '-y', ...args]);
}

/** Gera mídias sintéticas via lavfi; chamar em beforeAll. */
export async function createMediaFixtures(): Promise<MediaFixtures> {
  const dir = await mkdtemp(join(tmpdir(), 'media-fixtures-'));
  const videoWithAudio = join(dir, 'with-audio.mp4');
  const videoWithoutAudio = join(dir, 'no-audio.mp4');
  const shortVideo = join(dir, 'short.mp4');
  const audioOnly = join(dir, 'audio.m4a');
  const notMedia = join(dir, 'notes.txt');
  const corruptedVideo = join(dir, 'corrupted.mp4');

  const video = (duration: number) => [
    '-f',
    'lavfi',
    '-i',
    `testsrc=duration=${duration}:size=320x240:rate=15`,
  ];
  const audio = (duration: number) => [
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=440:duration=${duration}`,
  ];

  await ffmpeg([
    ...video(3),
    ...audio(3),
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-shortest',
    videoWithAudio,
  ]);
  await ffmpeg([
    ...video(3),
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    videoWithoutAudio,
  ]);
  await ffmpeg([
    ...video(1),
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    shortVideo,
  ]);
  await ffmpeg([...audio(2), '-c:a', 'aac', audioOnly]);
  await writeFile(notMedia, 'isto não é um arquivo de mídia');
  await writeFile(corruptedVideo, Buffer.from('not-an-mp4-at-all-0123456789'));

  return {
    dir,
    videoWithAudio,
    videoWithoutAudio,
    shortVideo,
    audioOnly,
    notMedia,
    corruptedVideo,
    cleanup: () => rm(dir, { recursive: true, force: true }),
  };
}
