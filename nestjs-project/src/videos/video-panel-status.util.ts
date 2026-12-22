import { VideoStatus } from './entities/video.entity';
import type { Video } from './entities/video.entity';

export const PANEL_STATUSES = [
  'draft',
  'processing',
  'published',
  'error',
] as const;
export type PanelStatus = (typeof PANEL_STATUSES)[number];

/**
 * Rótulo do painel (derivado, nunca persistido). Precedência:
 * published > error > processing > draft.
 */
export function toPanelStatus(
  video: Pick<Video, 'status' | 'published_at'>,
): PanelStatus {
  if (video.published_at) return 'published';
  if (video.status === VideoStatus.ERROR) return 'error';
  if (video.status === VideoStatus.PROCESSING) return 'processing';
  return 'draft';
}

/** Mesma regra de `toPanelStatus`, como condição SQL sobre o alias informado. */
export function panelStatusCondition(
  status: PanelStatus,
  alias = 'video',
): string {
  const notPublished = `${alias}.published_at IS NULL`;
  switch (status) {
    case 'published':
      return `${alias}.published_at IS NOT NULL`;
    case 'error':
      return `${notPublished} AND ${alias}.status = '${VideoStatus.ERROR}'`;
    case 'processing':
      return `${notPublished} AND ${alias}.status = '${VideoStatus.PROCESSING}'`;
    case 'draft':
      return `${notPublished} AND ${alias}.status NOT IN ('${VideoStatus.ERROR}', '${VideoStatus.PROCESSING}')`;
  }
}
