import { bigintTransformer } from './bigint.transformer';

describe('bigintTransformer', () => {
  it('converte string do banco em number', () => {
    expect(bigintTransformer.from('10737418240')).toBe(10737418240);
  });

  it('converte "0" em 0', () => {
    expect(bigintTransformer.from('0')).toBe(0);
  });

  it('mantém null e undefined como null na leitura', () => {
    expect(bigintTransformer.from(null)).toBeNull();
    expect(bigintTransformer.from(undefined)).toBeNull();
  });

  it('mantém o number na escrita e preserva null', () => {
    expect(bigintTransformer.to(10737418240)).toBe(10737418240);
    expect(bigintTransformer.to(null)).toBeNull();
  });
});
