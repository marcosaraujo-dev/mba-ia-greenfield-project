import { ValueTransformer } from 'typeorm';

/**
 * O driver `pg` devolve colunas `bigint` como string. Este transformer converte
 * string ↔ number; é seguro até 2^53 (≈ 9 PiB), acima dos 10 GiB do domínio.
 */
export const bigintTransformer: ValueTransformer = {
  to: (value: number | null | undefined): number | null | undefined => value,
  from: (value: string | null | undefined): number | null =>
    value === null || value === undefined ? null : Number(value),
};
