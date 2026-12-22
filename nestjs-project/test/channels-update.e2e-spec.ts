import request from 'supertest';
import { Channel } from '../src/channels/entities/channel.entity';
import { User } from '../src/users/entities/user.entity';
import {
  createE2eApp,
  registerConfirmAndLogin,
  resetE2eState,
} from '../src/test/e2e-app';
import type { E2eContext } from '../src/test/e2e-app';

interface ChannelBody {
  nickname: string;
  name: string;
  description: string | null;
  error?: string;
}

const OWNER = 'owner@example.com';

describe('channels-update', () => {
  let ctx: E2eContext;
  let token: string;

  const patch = (
    body: Record<string, unknown>,
    auth: string | null = token,
  ) => {
    const req = request(ctx.app.getHttpServer())
      .patch('/channels/me')
      .send(body);
    return auth ? req.set('Authorization', `Bearer ${auth}`) : req;
  };
  const channelOf = async (email: string) => {
    const user = await ctx.dataSource
      .getRepository(User)
      .findOneByOrFail({ email });
    return ctx.dataSource
      .getRepository(Channel)
      .findOneByOrFail({ user_id: user.id });
  };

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
  });

  test('atualizacao-completa', async () => {
    const res = await patch({
      nickname: 'meu_canal',
      name: 'Meu Canal',
      description: 'Vídeos de teste',
    }).expect(200);

    expect(res.body).toMatchObject({
      nickname: 'meu_canal',
      name: 'Meu Canal',
      description: 'Vídeos de teste',
    });
    expect(await channelOf(OWNER)).toMatchObject({
      nickname: 'meu_canal',
      name: 'Meu Canal',
      description: 'Vídeos de teste',
    });
  });

  test('parcial-limpar-e-vazio', async () => {
    await patch({ description: 'inicial' }).expect(200);
    const before = await channelOf(OWNER);

    const named = await patch({ name: 'Novo Nome' }).expect(200);
    expect(named.body).toMatchObject({
      name: 'Novo Nome',
      nickname: before.nickname,
      description: 'inicial',
    });

    const cleared = await patch({ description: null }).expect(200);
    expect((cleared.body as ChannelBody).description).toBeNull();

    const empty = await patch({}).expect(200);
    expect(empty.body).toMatchObject({ name: 'Novo Nome', description: null });
  });

  test('nickname-minusculo', async () => {
    const res = await patch({ nickname: 'MeuCanal' }).expect(200);

    expect((res.body as ChannelBody).nickname).toBe('meucanal');
    expect((await channelOf(OWNER)).nickname).toBe('meucanal');
  });

  test('nickname-em-uso', async () => {
    await registerConfirmAndLogin(ctx.app, 'other@example.com');
    ctx.throttlerStorage.storage.clear();
    const other = await channelOf('other@example.com');

    const taken = await patch({ nickname: other.nickname }).expect(409);
    expect((taken.body as ChannelBody).error).toBe('NICKNAME_ALREADY_TAKEN');

    const own = await channelOf(OWNER);
    await patch({ nickname: own.nickname }).expect(200);
  });

  test('nickname-antigo-liberado', async () => {
    const otherToken = await registerConfirmAndLogin(
      ctx.app,
      'other@example.com',
    );
    ctx.throttlerStorage.storage.clear();
    const oldNickname = (await channelOf(OWNER)).nickname;

    await patch({ nickname: 'novo_nickname' }).expect(200);
    await patch({ nickname: oldNickname }, otherToken).expect(200);
  });

  test.each([
    ['nickname com 2 caracteres', { nickname: 'ab' }],
    ['nickname com hífen', { nickname: 'meu-canal' }],
    ['nickname com espaço', { nickname: 'meu canal' }],
    ['name vazio', { name: '' }],
    ['name com 51 caracteres', { name: 'a'.repeat(51) }],
    ['description com 1001 caracteres', { description: 'a'.repeat(1001) }],
    ['propriedade desconhecida', { user_id: 'x' }],
  ])('validacao: %s', async (_name, body) => {
    const res = await patch(body).expect(400);

    expect((res.body as ChannelBody).error).toBe('VALIDATION_ERROR');
  });

  test('sem-token-e-sem-canal', async () => {
    await patch({ name: 'x' }, null).expect(401);

    const channel = await channelOf(OWNER);
    await ctx.dataSource.getRepository(Channel).delete({ id: channel.id });
    const res = await patch({ name: 'x' }).expect(404);

    expect((res.body as ChannelBody).error).toBe('CHANNEL_NOT_FOUND');
  });
});
