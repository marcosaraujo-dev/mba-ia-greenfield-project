import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Channel } from '../../channels/entities/channel.entity';
import { RefreshToken } from '../../auth/entities/refresh-token.entity';
import { VerificationToken } from '../../auth/entities/verification-token.entity';
import {
  cleanAllTables,
  createTestDataSource,
} from '../../test/create-test-data-source';
import { Category } from '../../categories/entities/category.entity';
import { Video, VideoStatus, VideoVisibility } from './video.entity';

const ALL_ENTITIES = [
  User,
  Channel,
  RefreshToken,
  VerificationToken,
  Video,
  Category,
];
const TEN_GIB = 10737418240;

describe('Video entity (integration)', () => {
  let dataSource: DataSource;
  let videoRepository: Repository<Video>;
  let channel: Channel;

  const buildVideo = (overrides: Partial<Video> = {}): Video =>
    videoRepository.create({
      public_id: 'abc123XYZ_-',
      channel_id: channel.id,
      title: 'meu-video',
      original_filename: 'meu-video.mp4',
      content_type: 'video/mp4',
      size_bytes: 1024,
      storage_key: 'videos/x/original',
      ...overrides,
    });

  beforeAll(async () => {
    dataSource = createTestDataSource(ALL_ENTITIES);
    await dataSource.initialize();
    videoRepository = dataSource.getRepository(Video);
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    const user = await dataSource
      .getRepository(User)
      .save({ email: 'dono@example.com', password: 'hashed' });
    channel = await dataSource.getRepository(Channel).save({
      name: 'Canal',
      nickname: 'canal',
      user_id: user.id,
    });
  });

  it('aplica status draft e preenche created_at e updated_at', async () => {
    const saved = await videoRepository.save(buildVideo());

    expect(saved.id).toBeDefined();
    expect(saved.status).toBe(VideoStatus.DRAFT);
    expect(saved.created_at).toBeInstanceOf(Date);
    expect(saved.updated_at).toBeInstanceOf(Date);
  });

  it('rejeita public_id duplicado', async () => {
    await videoRepository.save(buildVideo());

    await expect(videoRepository.save(buildVideo())).rejects.toThrow(
      QueryFailedError,
    );
  });

  it('rejeita channel_id inexistente (chave estrangeira)', async () => {
    await expect(
      videoRepository.save(
        buildVideo({ channel_id: '00000000-0000-4000-8000-000000000000' }),
      ),
    ).rejects.toThrow(/foreign key/i);
  });

  it('rejeita título nulo (NOT NULL)', async () => {
    await expect(
      videoRepository.save(buildVideo({ title: null as unknown as string })),
    ).rejects.toThrow(QueryFailedError);
  });

  it('rejeita status fora do enum', async () => {
    await expect(
      videoRepository.save(
        buildVideo({ status: 'published' as unknown as VideoStatus }),
      ),
    ).rejects.toThrow(/invalid input value for enum/i);
  });

  it('grava e lê size_bytes de 10 GiB como number', async () => {
    const saved = await videoRepository.save(
      buildVideo({ size_bytes: TEN_GIB, bit_rate: 8000000 }),
    );

    const found = await videoRepository.findOneByOrFail({ id: saved.id });
    expect(found.size_bytes).toBe(TEN_GIB);
    expect(found.bit_rate).toBe(8000000);
  });

  it('mantém metadados do worker nulos até serem preenchidos', async () => {
    const saved = await videoRepository.save(buildVideo());

    const found = await videoRepository.findOneByOrFail({ id: saved.id });
    expect(found.bit_rate).toBeNull();
    expect(found.duration_seconds).toBeNull();
    expect(found.thumbnail_key).toBeNull();
    expect(found.upload_id).toBeNull();
  });

  it('carrega os vídeos pela relação Channel.videos', async () => {
    await videoRepository.save(buildVideo());

    const found = await dataSource.getRepository(Channel).findOneOrFail({
      where: { id: channel.id },
      relations: { videos: true },
    });
    expect(found.videos).toHaveLength(1);
  });

  describe('colunas de gerenciamento (Fase 04)', () => {
    it('aplica visibility public, contadores 0 e demais campos nulos', async () => {
      const saved = await videoRepository.save(buildVideo());

      const found = await videoRepository.findOneByOrFail({ id: saved.id });
      expect(found.visibility).toBe(VideoVisibility.PUBLIC);
      expect(found.view_count).toBe(0);
      expect(found.like_count).toBe(0);
      expect(found.comment_count).toBe(0);
      expect(found.description).toBeNull();
      expect(found.category_id).toBeNull();
      expect(found.published_at).toBeNull();
      expect(found.custom_thumbnail_key).toBeNull();
    });

    it('rejeita published_at quando o status não é ready', async () => {
      await expect(
        videoRepository.save(
          buildVideo({
            status: VideoStatus.PROCESSING,
            published_at: new Date(),
          }),
        ),
      ).rejects.toThrow(/CHK_videos_published_requires_ready/);
    });

    it('aceita published_at quando o status é ready', async () => {
      const saved = await videoRepository.save(
        buildVideo({ status: VideoStatus.READY, published_at: new Date() }),
      );

      expect(saved.published_at).toBeInstanceOf(Date);
    });

    it.each(['view_count', 'like_count', 'comment_count'] as const)(
      'rejeita %s negativo',
      async (counter) => {
        await expect(
          videoRepository.save(buildVideo({ [counter]: -1 })),
        ).rejects.toThrow(QueryFailedError);
      },
    );

    it('rejeita category_id inexistente (chave estrangeira)', async () => {
      await expect(
        videoRepository.save(
          buildVideo({ category_id: '00000000-0000-4000-8000-000000000000' }),
        ),
      ).rejects.toThrow(QueryFailedError);
    });

    it('aceita category_id existente e carrega a relação category', async () => {
      const category = await dataSource
        .getRepository(Category)
        .save({ slug: 'music', name: 'Música' });
      const saved = await videoRepository.save(
        buildVideo({ category_id: category.id }),
      );

      const found = await videoRepository.findOneOrFail({
        where: { id: saved.id },
        relations: { category: true },
      });
      expect(found.category?.slug).toBe('music');
    });

    it('rejeita visibility fora de public e unlisted', async () => {
      await expect(
        videoRepository.save(
          buildVideo({ visibility: 'private' as VideoVisibility }),
        ),
      ).rejects.toThrow(QueryFailedError);
    });
  });
});
