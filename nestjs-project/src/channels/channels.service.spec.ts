import { DataSource, QueryFailedError } from 'typeorm';
import {
  ChannelNotFoundException,
  NicknameAlreadyTakenException,
} from '../common/exceptions/domain.exception';
import { ChannelsService } from './channels.service';
import { Channel } from './entities/channel.entity';

type MockManager = Record<'findOne' | 'create' | 'save', jest.Mock>;

function makeManager(overrides: Partial<MockManager> = {}): MockManager {
  return {
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    ...overrides,
  };
}

function makeChannel(nickname: string): Channel {
  const c = new Channel();
  c.id = 'uuid';
  c.nickname = nickname;
  c.name = nickname;
  c.user_id = 'user-id';
  c.description = null;
  c.created_at = new Date();
  c.updated_at = new Date();
  return c;
}

function makeUniqueError(): QueryFailedError {
  return Object.assign(new QueryFailedError('INSERT', [], new Error()), {
    code: '23505',
    detail: 'Key (nickname)=(abc) already exists.',
  });
}

function makeDataSource(manager: MockManager): DataSource {
  return {
    transaction: jest.fn((cb: (manager: MockManager) => Promise<unknown>) =>
      cb(manager),
    ),
  } as unknown as DataSource;
}

describe('ChannelsService', () => {
  describe('createChannel', () => {
    it('derives nickname from email prefix and saves when no collision', async () => {
      const channel = makeChannel('test');
      const manager = makeManager({
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockReturnValue(channel),
        save: jest.fn().mockResolvedValue(channel),
      });
      const service = new ChannelsService(makeDataSource(manager));

      const result = await service.createChannel('user-id', 'test@example.com');

      expect(manager.findOne).toHaveBeenCalledWith(Channel, {
        where: { nickname: 'test' },
      });
      expect(manager.save).toHaveBeenCalledTimes(1);
      expect(result.nickname).toBe('test');
    });

    it('retries with suffix when pre-check finds existing nickname', async () => {
      const colliding = makeChannel('john');
      const resolved = makeChannel('john_abc');
      const manager = makeManager({
        findOne: jest
          .fn()
          .mockResolvedValueOnce(colliding)
          .mockResolvedValueOnce(null),
        create: jest.fn().mockReturnValue(resolved),
        save: jest.fn().mockResolvedValue(resolved),
      });
      const service = new ChannelsService(makeDataSource(manager));

      const result = await service.createChannel('user-id', 'john@example.com');

      expect(manager.findOne).toHaveBeenCalledTimes(2);
      expect(manager.save).toHaveBeenCalledTimes(1);
      expect(result.nickname).toMatch(/^john_[a-z0-9]{3}$/);
    });

    it('retries with suffix on concurrent unique constraint violation', async () => {
      const resolved = makeChannel('alice_abc');
      const manager = makeManager({
        findOne: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(null),
        create: jest.fn().mockReturnValue(resolved),
        save: jest
          .fn()
          .mockRejectedValueOnce(makeUniqueError())
          .mockResolvedValueOnce(resolved),
      });
      const service = new ChannelsService(makeDataSource(manager));

      const result = await service.createChannel(
        'user-id',
        'alice@example.com',
      );

      expect(manager.save).toHaveBeenCalledTimes(2);
      expect(result.nickname).toMatch(/^alice/);
    });

    it('throws after exhausting max retries', async () => {
      const existing = makeChannel('bob');
      const manager = makeManager({
        findOne: jest.fn().mockResolvedValue(existing),
        create: jest.fn(),
        save: jest.fn(),
      });
      const service = new ChannelsService(makeDataSource(manager));

      await expect(
        service.createChannel('user-id', 'bob@example.com'),
      ).rejects.toThrow(
        'Nickname conflict could not be resolved after max retries',
      );
    });

    it('re-throws non-unique-constraint errors immediately', async () => {
      const unexpectedError = new Error('Connection lost');
      const channel = makeChannel('carol');
      const manager = makeManager({
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockReturnValue(channel),
        save: jest.fn().mockRejectedValue(unexpectedError),
      });
      const service = new ChannelsService(makeDataSource(manager));

      await expect(
        service.createChannel('user-id', 'carol@example.com'),
      ).rejects.toThrow('Connection lost');
      expect(manager.save).toHaveBeenCalledTimes(1);
    });
  });
});

describe('ChannelsService (updateChannel and lookups)', () => {
  const repo = {
    findOne: jest.fn(),
    exists: jest.fn(),
    save: jest.fn((c: Channel) => Promise.resolve(c)),
  };
  const service = new ChannelsService({
    getRepository: () => repo,
  } as unknown as DataSource);

  beforeEach(() => {
    jest.clearAllMocks();
    repo.save.mockImplementation((c: Channel) => Promise.resolve(c));
    repo.exists.mockResolvedValue(false);
  });

  it('should change only the properties present', async () => {
    const channel = makeChannel('antigo');
    channel.description = 'desc';
    repo.findOne.mockResolvedValue(channel);

    const result = await service.updateChannel('user-id', { name: 'Novo' });

    expect(result).toMatchObject({
      nickname: 'antigo',
      name: 'Novo',
      description: 'desc',
    });
    expect(repo.exists).not.toHaveBeenCalled();
  });

  it('should clear the description with null and keep everything with {}', async () => {
    const channel = makeChannel('antigo');
    channel.description = 'desc';
    repo.findOne.mockResolvedValue(channel);

    await service.updateChannel('user-id', {});
    expect(channel.description).toBe('desc');

    await service.updateChannel('user-id', { description: null });
    expect(channel.description).toBeNull();
  });

  it('should accept the own current nickname without a lookup', async () => {
    repo.findOne.mockResolvedValue(makeChannel('meu_canal'));

    await expect(
      service.updateChannel('user-id', { nickname: 'meu_canal' }),
    ).resolves.toMatchObject({ nickname: 'meu_canal' });
    expect(repo.exists).not.toHaveBeenCalled();
  });

  it('should reject a nickname that belongs to another channel', async () => {
    repo.findOne.mockResolvedValue(makeChannel('antigo'));
    repo.exists.mockResolvedValue(true);

    await expect(
      service.updateChannel('user-id', { nickname: 'ocupado' }),
    ).rejects.toBeInstanceOf(NicknameAlreadyTakenException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('should map a concurrent unique violation to NICKNAME_ALREADY_TAKEN', async () => {
    repo.findOne.mockResolvedValue(makeChannel('antigo'));
    repo.save.mockRejectedValue(makeUniqueError());

    await expect(
      service.updateChannel('user-id', { nickname: 'corrida' }),
    ).rejects.toBeInstanceOf(NicknameAlreadyTakenException);
  });

  it('should rethrow errors that are not a nickname violation', async () => {
    repo.findOne.mockResolvedValue(makeChannel('antigo'));
    repo.save.mockRejectedValue(new Error('boom'));

    await expect(
      service.updateChannel('user-id', { name: 'x' }),
    ).rejects.toThrow('boom');
  });

  it('should throw CHANNEL_NOT_FOUND when the user has no channel', async () => {
    repo.findOne.mockResolvedValue(null);

    await expect(
      service.updateChannel('user-id', { name: 'x' }),
    ).rejects.toBeInstanceOf(ChannelNotFoundException);
  });

  it('findEntityByNickname should return the channel or throw CHANNEL_NOT_FOUND', async () => {
    const channel = makeChannel('abc');
    repo.findOne.mockResolvedValueOnce(channel);
    await expect(service.findEntityByNickname('abc')).resolves.toBe(channel);

    repo.findOne.mockResolvedValueOnce(null);
    await expect(service.findEntityByNickname('zzz')).rejects.toBeInstanceOf(
      ChannelNotFoundException,
    );
  });
});
