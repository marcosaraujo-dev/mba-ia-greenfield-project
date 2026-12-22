import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../common/pagination/pagination-query.dto';
import { PANEL_STATUSES } from '../video-panel-status.util';
import type { PanelStatus } from '../video-panel-status.util';

export const PANEL_SORT_FIELDS = ['created_at', 'published_at'] as const;
export type PanelSortField = (typeof PANEL_SORT_FIELDS)[number];
export const PANEL_ORDERS = ['asc', 'desc'] as const;
export type PanelOrder = (typeof PANEL_ORDERS)[number];

export class PanelQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: PANEL_STATUSES })
  @IsOptional()
  @IsIn(PANEL_STATUSES)
  status?: PanelStatus;

  @ApiPropertyOptional({ enum: PANEL_SORT_FIELDS, default: 'created_at' })
  @IsOptional()
  @IsIn(PANEL_SORT_FIELDS)
  sortBy: PanelSortField = 'created_at';

  @ApiPropertyOptional({ enum: PANEL_ORDERS, default: 'desc' })
  @IsOptional()
  @IsIn(PANEL_ORDERS)
  order: PanelOrder = 'desc';
}
