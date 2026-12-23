import { AppDataSource } from '../data-source';
import { seedCategories } from './categories.seed';

async function runSeed(): Promise<void> {
  await AppDataSource.initialize();
  console.log('Database connection initialized');

  await seedCategories(AppDataSource);
  console.log('Categories seeded');

  await AppDataSource.destroy();
  console.log('Database connection closed');
}

runSeed().catch((error: unknown) => {
  console.error('Seed failed:', error);
  process.exit(1);
});
