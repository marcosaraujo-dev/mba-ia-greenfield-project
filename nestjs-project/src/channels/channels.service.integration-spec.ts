import { DataSource, Repository } from 'typeorm';
import { Category } from '../categories/entities/category.entity';
import { RefreshToken } from '../auth/entities/refresh-token.entity';
import { VerificationToken } from '../auth/entities/verification-token.entity';
import {
  cleanAllTables,
  createTestDataSource,
} from '../test/create-test-data-source';
import { User } from '../users/entities/user.entity';
import { ChannelsService } from './channels.service';
import { Channel } from './entities/channel.entity';
import { Video } from '../videos/entities/video.entity';

const ALL_ENTITIES = [
  User,
  Channel,
  RefreshToken,
  VerificationToken,
  Video,
  Category,
];

describe('ChannelsService (integration)', () => {
  let dataSource: DataSource;
  let channelsService: ChannelsService;
  let userRepository: Repository<User>;
  let channelRepository: Repository<Channel>;

  beforeAll(async () => {
    dataSource = createTestDataSource(ALL_ENTITIES);
    await dataSource.initialize();
    userRepository = dataSource.getRepository(User);
    channelRepository = dataSource.getRepository(Channel);
    channelsService = new ChannelsService(dataSource);
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
  });

  let userCounter = 0;
  async function createUser(): Promise<User> {
    return userRepository.save(
      userRepository.create({
        email: `ch_svc_${++userCounter}@example.com`,
        password: 'hashed',
      }),
    );
  }

  describe('createChannel', () => {
    it('persists a channel derived from email', async () => {
      const user = await createUser();

      const channel = await channelsService.createChannel(
        user.id,
        'mynick@example.com',
      );

      expect(channel.id).toBeDefined();
      expect(channel.nickname).toBe('mynick');
      expect(channel.name).toBe('mynick');
      expect(channel.user_id).toBe(user.id);

      const persisted = await channelRepository.findOneBy({ user_id: user.id });
      expect(persisted).not.toBeNull();
      expect(persisted!.nickname).toBe('mynick');
    });

    it('derives nickname from email prefix', async () => {
      const user = await createUser();

      const channel = await channelsService.createChannel(
        user.id,
        'John.Doe+tag@example.com',
      );

      expect(channel.nickname).toBe('johndoetag');
    });

    it('resolves nickname collision by appending a suffix', async () => {
      const user1 = await createUser();
      const user2 = await createUser();

      await channelsService.createChannel(user1.id, 'shared@example.com');
      const channel2 = await channelsService.createChannel(
        user2.id,
        'shared@example.com',
      );

      expect(channel2.nickname).toMatch(/^shared_[a-z0-9]{3}$/);

      const channels = await channelRepository.find();
      expect(channels).toHaveLength(2);
    });
  });

  describe('updateChannel and findByNickname', () => {
    async function channelOf(email: string): Promise<User> {
      const user = await userRepository.save(
        userRepository.create({ email, password: 'hashed' }),
      );
      await channelsService.createChannel(user.id, email);
      return user;
    }

    it('should persist the edit and release the previous nickname', async () => {
      const first = await channelOf('primeiro@example.com');
      const second = await channelOf('segundo@example.com');

      const updated = await channelsService.updateChannel(first.id, {
        nickname: 'meu_canal',
        name: 'Meu Canal',
        description: 'Vídeos de teste',
      });

      expect(updated).toMatchObject({
        nickname: 'meu_canal',
        name: 'Meu Canal',
        description: 'Vídeos de teste',
      });
      const stored = await dataSource
        .getRepository(Channel)
        .findOneByOrFail({ user_id: first.id });
      expect(stored.nickname).toBe('meu_canal');

      // o nickname antigo ('primeiro') fica livre para o outro canal
      await expect(
        channelsService.updateChannel(second.id, { nickname: 'primeiro' }),
      ).resolves.toMatchObject({ nickname: 'primeiro' });
    });

    it('should reject a nickname owned by another channel', async () => {
      const first = await channelOf('um@example.com');
      await channelOf('dois@example.com');

      await expect(
        channelsService.updateChannel(first.id, { nickname: 'dois' }),
      ).rejects.toMatchObject({ errorCode: 'NICKNAME_ALREADY_TAKEN' });
    });

    it('findByNickname should find an existing channel and miss unknown or upper-case nicknames', async () => {
      await channelOf('visivel@example.com');

      await expect(
        channelsService.findByNickname('visivel'),
      ).resolves.toMatchObject({ nickname: 'visivel' });
      await expect(
        channelsService.findByNickname('inexistente'),
      ).rejects.toMatchObject({ errorCode: 'CHANNEL_NOT_FOUND' });
      await expect(
        channelsService.findByNickname('VISIVEL'),
      ).rejects.toMatchObject({ errorCode: 'CHANNEL_NOT_FOUND' });
    });
  });
});
