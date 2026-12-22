import { getOffset, toPaginated } from './pagination.util';

describe('pagination.util', () => {
  describe('getOffset', () => {
    it('retorna 0 na primeira página', () => {
      expect(getOffset(1, 20)).toBe(0);
    });

    it('avança pageSize itens por página', () => {
      expect(getOffset(3, 20)).toBe(40);
    });
  });

  describe('toPaginated', () => {
    it('monta o envelope com items, total, page e pageSize', () => {
      const items = [{ id: 1 }, { id: 2 }];

      expect(toPaginated(items, 45, { page: 2, pageSize: 20 })).toEqual({
        items,
        total: 45,
        page: 2,
        pageSize: 20,
      });
    });

    it('aceita lista vazia', () => {
      expect(toPaginated([], 0, { page: 1, pageSize: 20 })).toEqual({
        items: [],
        total: 0,
        page: 1,
        pageSize: 20,
      });
    });
  });
});
