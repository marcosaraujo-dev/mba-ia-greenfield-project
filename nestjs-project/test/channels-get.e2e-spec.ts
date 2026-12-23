import request from 'supertest';
import { Channel } from '../src/channels/entities/channel.entity';
import { User } from '../src/users/entities/user.entity';
import {
  createE2eApp,
  registerConfirmAndLogin,
  resetE2eState,
} from '../src/test/e2e-app';
import type { E2eContext } from '../src/test/e2e-app';

const OWNER = 'owner@example.com';

describe('channels-get', () => {
  let ctx: E2eContext;
  let token: string;
  let channel: Channel;

  const get = (nickname: string) =>
    request(ctx.app.getHttpServer()).get(`/channels/${nickname}`);

  beforeAll(async () => {
    ctx = await createE2eApp();
  });

  afterAll(async () => {
    await resetE2eState(ctx);
    await ctx.app.close();
  });

  beforeEach(async () => {
    await resetE2eState(ctx);
    token = await registerConfirmAndLogin(ctx.app, OWNER);
    ctx.throttlerStorage.storage.clear();
    const user = await ctx.dataSource
      .getRepository(User)
      .findOneByOrFail({ email: OWNER });
    channel = await ctx.dataSource
      .getRepository(Channel)
      .findOneByOrFail({ user_id: user.id });
  });

  test('canal-publico', async () => {
    const res = await get(channel.nickname).expect(200);

    expect(res.body).toEqual({
      nickname: channel.nickname,
      name: channel.name,
      description: null,
      createdAt: expect.any(String) as string,
      updatedAt: expect.any(String) as string,
    });
  });

  test('sem-dados-internos', async () => {
    const res = await get(channel.nickname).expect(200);
    const body = res.body as Record<string, unknown>;

    expect(body).not.toHaveProperty('id');
    expect(body).not.toHaveProperty('user_id');
    expect(body).not.toHaveProperty('user');
    expect(JSON.stringify(body)).not.toContain(OWNER);
  });

  test('nao-encontrado', async () => {
    const res = await get('inexistente').expect(404);

    expect((res.body as { error: string }).error).toBe('CHANNEL_NOT_FOUND');
  });

  test('apos-troca-de-nickname', async () => {
    const oldNickname = channel.nickname;
    await request(ctx.app.getHttpServer())
      .patch('/channels/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ nickname: 'novo_nickname' })
      .expect(200);

    await get('novo_nickname').expect(200);
    const old = await get(oldNickname).expect(404);
    expect((old.body as { error: string }).error).toBe('CHANNEL_NOT_FOUND');
  });
});
