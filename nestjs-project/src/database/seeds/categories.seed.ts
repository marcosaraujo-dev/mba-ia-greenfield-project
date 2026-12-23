import type { DataSource } from 'typeorm';

export const CATEGORY_SEED = [
  { slug: 'music', name: 'Música' },
  { slug: 'gaming', name: 'Jogos' },
  { slug: 'education', name: 'Educação' },
  { slug: 'entertainment', name: 'Entretenimento' },
  { slug: 'sports', name: 'Esportes' },
  { slug: 'news', name: 'Notícias' },
  { slug: 'technology', name: 'Tecnologia' },
  { slug: 'travel', name: 'Viagens' },
  { slug: 'comedy', name: 'Comédia' },
  { slug: 'film', name: 'Filmes e animação' },
] as const;

/** Insere as categorias iniciais; idempotente por `slug`. */
export async function seedCategories(dataSource: DataSource): Promise<void> {
  for (const { slug, name } of CATEGORY_SEED) {
    await dataSource.query(
      `INSERT INTO "categories" ("slug", "name") VALUES ($1, $2) ON CONFLICT ("slug") DO NOTHING`,
      [slug, name],
    );
  }
}
