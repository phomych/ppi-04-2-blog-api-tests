import { admin, anna, api, bearer, bohdan, createPost, pool, resetDatabase } from './helpers.js';

beforeEach(resetDatabase);
afterAll(() => pool.end());

const countPosts = async () => (await pool.query('SELECT count(*)::int AS n FROM posts')).rows[0].n;
const titles = (body: { items: { title: string }[] }) => body.items.map((post) => post.title);

describe('POST /posts', () => {
  it('створює пост і зберігає його в базі', async () => {
    const { body } = await api
      .post('/posts')
      .set('Authorization', anna)
      .send({ title: 'Карпати', content: 'Маршрут', tags: ['Гори', 'гори', ' зима '], status: 'published' })
      .expect(201);

    expect(body).toMatchObject({ id: 1, authorId: 'anna', tags: ['гори', 'зима'], status: 'published' });
    const { rows } = await pool.query('SELECT author_id, title, tags, status FROM posts');
    expect(rows).toEqual([
      { author_id: 'anna', title: 'Карпати', tags: ['гори', 'зима'], status: 'published' },
    ]);
  });

  it('без status створює чернетку', async () => {
    const { body } = await api
      .post('/posts')
      .set('Authorization', anna)
      .send({ title: 'Карпати', content: 'Маршрут' })
      .expect(201);
    expect(body).toMatchObject({ status: 'draft', tags: [] });
  });

  it('автора бере з токена, а не з тіла запиту', async () => {
    const { body } = await api
      .post('/posts')
      .set('Authorization', anna)
      .send({ title: 'Карпати', content: 'Маршрут', authorId: 'bohdan' })
      .expect(201);
    expect(body.authorId).toBe('anna');
  });

  it.each([
    ['без заголовка', { content: 'Текст' }],
    ['порожній текст', { title: 'Пост', content: ' ' }],
    ['невідомий статус', { title: 'Пост', content: 'Текст', status: 'archived' }],
    ['теги не масив', { title: 'Пост', content: 'Текст', tags: 'гори' }],
    ['11 тегів', { title: 'Пост', content: 'Текст', tags: Array.from({ length: 11 }, (_, i) => `т${i}`) }],
  ])('400: %s', async (_name, body) => {
    await api.post('/posts').set('Authorization', anna).send(body).expect(400);
    expect(await countPosts()).toBe(0);
  });

  it.each([
    ['немає токена', undefined],
    ['токен із чужим секретом', bearer('anna', 'user', 'інший секрет')],
    ['токен із невідомою роллю', bearer('anna', 'owner')],
  ])('401: %s', async (_name, token) => {
    const call = api.post('/posts').send({ title: 'Пост', content: 'Текст' });
    await (token ? call.set('Authorization', token) : call).expect(401);
    expect(await countPosts()).toBe(0);
  });

  it('без токена тіло не розбирається: зламаний JSON теж дає 401', async () => {
    await api.post('/posts').type('json').send('{').expect(401);
    await api.post('/posts').set('Authorization', anna).type('json').send('{').expect(400);
  });
});

describe('GET /posts', () => {
  it('віддає сторінку, загальну кількість і нові пости спочатку', async () => {
    for (let i = 1; i <= 5; i++) await createPost({ title: `Пост ${i}` });

    const { body } = await api.get('/posts?page=2&limit=2').expect(200);
    expect(titles(body)).toEqual(['Пост 3', 'Пост 2']);
    expect(body).toMatchObject({ total: 5, page: 2, limit: 2 });
  });

  it('фільтрує за тегом незалежно від регістру', async () => {
    await createPost({ title: 'Гори', tags: ['гори'] });
    await createPost({ title: 'Море', tags: ['море'] });

    const { body } = await api.get(`/posts?tag=${encodeURIComponent('ГОРИ')}`).expect(200);
    expect(titles(body)).toEqual(['Гори']);
    expect(body.total).toBe(1);
  });

  it('чернетки бачать лише автор та admin', async () => {
    await createPost({ title: 'Опубліковано' });
    await createPost({ title: 'Чернетка', status: 'draft' });
    const list = async (token?: string) => {
      const call = api.get('/posts');
      return titles((await (token ? call.set('Authorization', token) : call).expect(200)).body);
    };

    expect(await list()).toEqual(['Опубліковано']);
    expect(await list(bohdan)).toEqual(['Опубліковано']);
    expect(await list(anna)).toEqual(['Чернетка', 'Опубліковано']);
    expect(await list(admin)).toEqual(['Чернетка', 'Опубліковано']);
  });

  it('фільтр status=draft показує лише свої чернетки', async () => {
    await createPost({ title: 'Опубліковано' });
    await createPost({ title: 'Чернетка Анни', status: 'draft' });
    await createPost({ title: 'Чернетка Богдана', status: 'draft' }, bohdan);

    const { body } = await api.get('/posts?status=draft').set('Authorization', anna).expect(200);
    expect(titles(body)).toEqual(['Чернетка Анни']);
    expect(body.total).toBe(1);
  });

  it.each(['page=0', 'limit=101', 'limit=abc', 'status=archived'])('400: %s', async (query) => {
    await api.get(`/posts?${query}`).expect(400);
  });
});

describe('GET /posts/:id', () => {
  it('віддає опублікований пост без токена', async () => {
    const post = await createPost({ title: 'Карпати', tags: ['гори'] });
    const { body } = await api.get(`/posts/${post.id}`).expect(200);
    expect(body).toEqual(post);
  });

  it('чужа чернетка й неіснуючий пост дають однакову відповідь 404', async () => {
    const draft = await createPost({ status: 'draft' });
    const hidden = await api.get(`/posts/${draft.id}`).set('Authorization', bohdan).expect(404);
    const missing = await api.get('/posts/999').set('Authorization', bohdan).expect(404);
    expect(hidden.body).toEqual(missing.body);
    await api.get(`/posts/${draft.id}`).set('Authorization', anna).expect(200);
  });
});

describe('PUT /posts/:id', () => {
  const change = { title: 'Нова назва', content: 'Новий текст', tags: ['нове'] };

  it('автор оновлює пост, статус не змінюється', async () => {
    const { id } = await createPost();
    await pool.query("UPDATE posts SET updated_at = '2020-01-01'");
    await api
      .put(`/posts/${id}`)
      .set('Authorization', anna)
      .send({ ...change, status: 'draft' })
      .expect(200);
    const { body } = await api.get(`/posts/${id}`).expect(200);
    expect(body).toMatchObject({ ...change, status: 'published' });
    expect(body.updatedAt).not.toMatch(/^2020/);
  });

  it.each([
    ['інший користувач', bohdan],
    ['admin', admin],
  ])('403: %s не може редагувати чужий пост', async (_name, token) => {
    const post = await createPost();
    await api.put(`/posts/${post.id}`).set('Authorization', token).send(change).expect(403);
    expect((await api.get(`/posts/${post.id}`)).body).toEqual(post);
  });

  it('404 для неіснуючого поста', async () => {
    await api.put('/posts/999').set('Authorization', anna).send(change).expect(404);
  });
});

describe('DELETE /posts/:id', () => {
  it.each([
    ['автор', anna],
    ['admin', admin],
  ])('%s видаляє пост', async (_name, token) => {
    const { id } = await createPost();
    await api.delete(`/posts/${id}`).set('Authorization', token).expect(204);
    expect(await countPosts()).toBe(0);
  });

  it('403 для іншого користувача, пост лишається', async () => {
    const { id } = await createPost();
    await api.delete(`/posts/${id}`).set('Authorization', bohdan).expect(403);
    expect(await countPosts()).toBe(1);
  });
});

describe('POST /posts/:id/publish', () => {
  it('після публікації чернетку бачать усі', async () => {
    const { id } = await createPost({ status: 'draft' });
    await api.get(`/posts/${id}`).expect(404);
    const { body } = await api.post(`/posts/${id}/publish`).set('Authorization', anna).expect(200);
    expect(body.status).toBe('published');
    await api.get(`/posts/${id}`).expect(200);
  });

  it('409, якщо пост уже опубліковано', async () => {
    const { id } = await createPost();
    await api.post(`/posts/${id}/publish`).set('Authorization', anna).expect(409);
  });

  it('чужу чернетку не публікує ні інший користувач, ні admin', async () => {
    const { id } = await createPost({ status: 'draft' });
    await api.post(`/posts/${id}/publish`).set('Authorization', bohdan).expect(404);
    await api.post(`/posts/${id}/publish`).set('Authorization', admin).expect(403);
    await api.get(`/posts/${id}`).expect(404);
  });
});

describe('GET /posts/:id/related', () => {
  it('віддає схожі пости, типово не більше п’яти', async () => {
    const { id } = await createPost({ tags: ['гори'] });
    for (let i = 1; i <= 6; i++) await createPost({ title: `Схожий ${i}`, tags: ['гори'] });

    const { body } = await api.get(`/posts/${id}/related`).expect(200);
    expect(titles(body)).toEqual(['Схожий 6', 'Схожий 5', 'Схожий 4', 'Схожий 3', 'Схожий 2']);
    expect(titles((await api.get(`/posts/${id}/related?limit=1`)).body)).toEqual(['Схожий 6']);
  });

  it('400 для неправильного limit, 404 для чужої чернетки', async () => {
    const { id } = await createPost({ status: 'draft' });
    await api.get(`/posts/${id}/related?limit=0`).set('Authorization', anna).expect(400);
    await api.get(`/posts/${id}/related`).expect(404);
  });
});

it('збій бази дає 500 без подробиць', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  await pool.query('ALTER TABLE posts RENAME TO posts_off');
  try {
    const { body } = await api.get('/posts').expect(500);
    expect(body).toEqual({ error: 'Внутрішня помилка сервера' });
  } finally {
    await pool.query('ALTER TABLE posts_off RENAME TO posts');
    log.mockRestore();
  }
});
