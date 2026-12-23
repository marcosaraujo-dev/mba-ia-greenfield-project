import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddVideoManagementColumns1797897327710 implements MigrationInterface {
  name = 'AddVideoManagementColumns1797897327710';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "videos" ADD "description" text`);
    await queryRunner.query(`ALTER TABLE "videos" ADD "category_id" uuid`);
    await queryRunner.query(
      `CREATE TYPE "public"."video_visibility" AS ENUM('public', 'unlisted')`,
    );
    await queryRunner.query(
      `ALTER TABLE "videos" ADD "visibility" "public"."video_visibility" NOT NULL DEFAULT 'public'`,
    );
    await queryRunner.query(
      `ALTER TABLE "videos" ADD "published_at" TIMESTAMP`,
    );
    await queryRunner.query(
      `ALTER TABLE "videos" ADD "custom_thumbnail_key" character varying(255)`,
    );
    await queryRunner.query(
      `ALTER TABLE "videos" ADD "view_count" integer NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "videos" ADD "like_count" integer NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "videos" ADD "comment_count" integer NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f9fe0463a9fa4899f41ab73651" ON "videos" ("category_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_a27e09cf23ef046fb480d94d97" ON "videos" ("channel_id", "published_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "videos" ADD CONSTRAINT "CHK_videos_comment_count_non_negative" CHECK ("comment_count" >= 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "videos" ADD CONSTRAINT "CHK_videos_like_count_non_negative" CHECK ("like_count" >= 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "videos" ADD CONSTRAINT "CHK_videos_view_count_non_negative" CHECK ("view_count" >= 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "videos" ADD CONSTRAINT "CHK_videos_published_requires_ready" CHECK ("published_at" IS NULL OR "status" = 'ready')`,
    );
    await queryRunner.query(
      `ALTER TABLE "videos" ADD CONSTRAINT "FK_f9fe0463a9fa4899f41ab736511" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "videos" DROP CONSTRAINT "FK_f9fe0463a9fa4899f41ab736511"`,
    );
    await queryRunner.query(
      `ALTER TABLE "videos" DROP CONSTRAINT "CHK_videos_published_requires_ready"`,
    );
    await queryRunner.query(
      `ALTER TABLE "videos" DROP CONSTRAINT "CHK_videos_view_count_non_negative"`,
    );
    await queryRunner.query(
      `ALTER TABLE "videos" DROP CONSTRAINT "CHK_videos_like_count_non_negative"`,
    );
    await queryRunner.query(
      `ALTER TABLE "videos" DROP CONSTRAINT "CHK_videos_comment_count_non_negative"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_a27e09cf23ef046fb480d94d97"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_f9fe0463a9fa4899f41ab73651"`,
    );
    await queryRunner.query(`ALTER TABLE "videos" DROP COLUMN "comment_count"`);
    await queryRunner.query(`ALTER TABLE "videos" DROP COLUMN "like_count"`);
    await queryRunner.query(`ALTER TABLE "videos" DROP COLUMN "view_count"`);
    await queryRunner.query(
      `ALTER TABLE "videos" DROP COLUMN "custom_thumbnail_key"`,
    );
    await queryRunner.query(`ALTER TABLE "videos" DROP COLUMN "published_at"`);
    await queryRunner.query(`ALTER TABLE "videos" DROP COLUMN "visibility"`);
    await queryRunner.query(`DROP TYPE "public"."video_visibility"`);
    await queryRunner.query(`ALTER TABLE "videos" DROP COLUMN "category_id"`);
    await queryRunner.query(`ALTER TABLE "videos" DROP COLUMN "description"`);
  }
}
