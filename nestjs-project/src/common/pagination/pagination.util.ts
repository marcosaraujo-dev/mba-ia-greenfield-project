export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export function getOffset(page: number, pageSize: number): number {
  return (page - 1) * pageSize;
}

export function toPaginated<T>(
  items: T[],
  total: number,
  query: { page: number; pageSize: number },
): Paginated<T> {
  return { items, total, page: query.page, pageSize: query.pageSize };
}
