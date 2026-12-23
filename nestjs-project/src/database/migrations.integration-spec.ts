import { DataSource } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { Channel } from '../channels/entities/channel.entity';
import { Video } from '../videos/entities/video.entity';
import { Category } from '../categories/entities/category.entity';
import { RefreshToken } from '../auth/entities/refresh-token.entity';
import { VerificationToken } from '../auth/entities/verification-token.entity';
import { CreateUsersAndChannels1775687773260 } from './migrations/1775687773260-CreateUsersAndChannels';
import { CreateAuthTokens1777579850478 } from './migrations/1777579850478-CreateAuthTokens';
import { CreateVideos1797445520668 } from './migrations/1797445520668-CreateVideos';
import { CreateCategories1797891592319 } from './migrations/1797891592319-CreateCategories';
import { AddVideoManagementColumns1797897327710 } from './migrations/1797897327710-AddVideoManagementColumns';
import { createTestDataSource } from '../test/create-test-data-source';

const MANAGED_TABLES = [
  'users',
  'channels',
  'refresh_tokens',
  'verification_tokens',
  'videos',
  'categories',
];

describe('Database migrations (integration)', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = createTestDataSource(
      [User, Channel, RefreshToken, VerificationToken, Video, Category],
      {
        synchronize: false,
        migrations: [
          CreateUsersAndChannels1775687773260,
          CreateAuthTokens1777579850478,
          CreateVideos1797445520668,
          CreateCategories1797891592319,
          AddVideoManagementColumns1797897327710,
        ],
      },
    );

    await dataSource.initialize();

    // Sequencial e com filhas primeiro: DROP ... CASCADE em paralelo gera
    // deadlock quando há chaves estrangeiras entre as tabelas (ex.: videos → channels).
    for (const table of [...MANAGED_TABLES].reverse()) {
      await dataSource.query(`DROP TABLE IF EXISTS "${table}" CASCADE`);
    }
    await dataSource.query(`DROP TABLE IF EXISTS "migrations" CASCADE`);
    // O enum sobrevive ao DROP TABLE; sem removê-lo, reaplicar as migrations
    // falha em qualquer banco que já tenha sido migrado.
    await dataSource.query(
      'DROP TYPE IF EXISTS "public"."verification_tokens_type_enum"',
    );
    await dataSource.query('DROP TYPE IF EXISTS "public"."video_status"');
    await dataSource.query('DROP TYPE IF EXISTS "public"."video_visibility"');
  });

  afterAll(async () => {
    // The last tests undo migrations, leaving tables missing.
    // Re-apply so the shared DB is fully migrated when subsequent suites run.
    await dataSource.runMigrations();
    await dataSource.destroy();
  });

  it('should apply all migrations and create all six tables', async () => {
    const ranMigrations = await dataSource.runMigrations();

    expect(ranMigrations).toHaveLength(5);

    const result = await dataSource.query<{ table_name: string }[]>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public'
         AND table_name = ANY($1::text[])
       ORDER BY table_name`,
      [MANAGED_TABLES],
    );
    const tableNames = result.map((r) => r.table_name);
    expect(tableNames).toEqual([
      'categories',
      'channels',
      'refresh_tokens',
      'users',
      'verification_tokens',
      'videos',
    ]);
  });

  it('should revert AddVideoManagementColumns and remove columns, enum and checks', async () => {
    await dataSource.undoLastMigration();

    const columns = await dataSource.query<{ column_name: string }[]>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'videos' AND column_name IN ('visibility', 'published_at', 'view_count')`,
    );
    const enums = await dataSource.query<{ typname: string }[]>(
      `SELECT typname FROM pg_type WHERE typname = 'video_visibility'`,
    );
    const checks = await dataSource.query<{ conname: string }[]>(
      `SELECT conname FROM pg_constraint WHERE conname LIKE 'CHK_videos_%'`,
    );
    expect(columns).toHaveLength(0);
    expect(enums).toHaveLength(0);
    expect(checks).toHaveLength(0);
  });

  it('should preserve existing videos with default values when applied over data', async () => {
    // Estado atual: AddVideoManagementColumns revertida; insere um vídeo legado.
    const user = await dataSource.query<{ id: string }[]>(
      `INSERT INTO "users" ("email", "password") VALUES ('mig@example.com', 'x') RETURNING id`,
    );
    const channel = await dataSource.query<{ id: string }[]>(
      `INSERT INTO "channels" ("name", "nickname", "user_id") VALUES ('Canal', 'mig_canal', $1) RETURNING id`,
      [user[0].id],
    );
    await dataSource.query(
      `INSERT INTO "videos" ("public_id", "channel_id", "title", "original_filename", "content_type", "size_bytes", "storage_key")
       VALUES ('legacyvid01', $1, 't', 'f.mp4', 'video/mp4', 1, 'videos/x/original')`,
      [channel[0].id],
    );

    await dataSource.runMigrations();

    const rows = await dataSource.query<
      { visibility: string; view_count: number; published_at: Date | null }[]
    >(`SELECT visibility, view_count, published_at FROM "videos"`);
    expect(rows).toHaveLength(1);
    expect(rows[0].visibility).toBe('public');
    expect(rows[0].view_count).toBe(0);
    expect(rows[0].published_at).toBeNull();

    await dataSource.query('DELETE FROM "videos"');
    await dataSource.query('DELETE FROM "channels"');
    await dataSource.query('DELETE FROM "users"');
    await dataSource.undoLastMigration();
    await dataSource.undoLastMigration();
  });

  it('should have removed the categories table after reverting CreateCategories', async () => {
    const tables = await dataSource.query<{ table_name: string }[]>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = 'categories'`,
    );
    expect(tables).toHaveLength(0);
  });

  it('should revert the videos migration and remove the table and enum', async () => {
    await dataSource.undoLastMigration();

    const tables = await dataSource.query<{ table_name: string }[]>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = 'videos'`,
    );
    const enums = await dataSource.query<{ typname: string }[]>(
      `SELECT typname FROM pg_type WHERE typname = 'video_status'`,
    );
    expect(tables).toHaveLength(0);
    expect(enums).toHaveLength(0);
  });
});
