import express from 'express';
import type { ErrorRequestHandler, Express } from 'express';
import type { Pool } from 'pg';
import { createAuth, currentUser, requireUser, type AuthUser } from './auth.js';
import {
  createPost,
  deletePost,
  findPost,
  getRelatedPosts,
  listPosts,
  publishPost,
  updatePost,
  type Post,
} from './posts.js';
import {
  HttpError,
  parseCreate,
  parseId,
  parseListQuery,
  parseRelatedLimit,
  parseUpdate,
} from './validation.js';

function notFound(): HttpError {
  return new HttpError(404, 'Не знайдено');
}

function assertAuthor(post: Post, user: AuthUser): void {
  if (post.authorId !== user.id) throw new HttpError(403, 'Недостатньо прав');
}

const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  // помилки Express та парсера тіла: зламаний JSON, завелике тіло тощо
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    res.status(400).json({ error: 'Некоректний запит' });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Внутрішня помилка сервера' });
};

export function createApp(pool: Pool): Express {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('Не задано JWT_SECRET');

  const app = express();
  app.disable('x-powered-by');

  const auth = createAuth(secret);
  // підключається після авторизації, щоб без токена відповідь була 401
  const json = express.json({ limit: '512kb' });

  // чужа чернетка для стороннього користувача не відрізняється від відсутнього поста
  async function loadVisiblePost(id: number, user: AuthUser | null): Promise<Post> {
    const post = await findPost(pool, id);
    if (!post) throw notFound();
    const visible =
      post.status === 'published' || user?.role === 'admin' || user?.id === post.authorId;
    if (!visible) throw notFound();
    return post;
  }

  app.post('/posts', auth.required, json, async (req, res) => {
    const user = requireUser(res);
    const post = await createPost(pool, user.id, parseCreate(req.body));
    res.status(201).json(post);
  });

  app.get('/posts', auth.optional, async (req, res) => {
    const query = parseListQuery(req.query);
    const { items, total } = await listPosts(pool, query, currentUser(res));
    res.json({ items, total, page: query.page, limit: query.limit });
  });

  app.get('/posts/:id', auth.optional, async (req, res) => {
    res.json(await loadVisiblePost(parseId(req.params.id), currentUser(res)));
  });

  app.get('/posts/:id/related', auth.optional, async (req, res) => {
    const limit = parseRelatedLimit(req.query.limit);
    const post = await loadVisiblePost(parseId(req.params.id), currentUser(res));
    res.json({ items: await getRelatedPosts(pool, post.id, limit) });
  });

  app.put('/posts/:id', auth.required, json, async (req, res) => {
    const user = requireUser(res);
    const post = await loadVisiblePost(parseId(req.params.id), user);
    assertAuthor(post, user);
    const updated = await updatePost(pool, post.id, user.id, parseUpdate(req.body));
    if (!updated) throw notFound();
    res.json(updated);
  });

  app.delete('/posts/:id', auth.required, async (req, res) => {
    const user = requireUser(res);
    const post = await loadVisiblePost(parseId(req.params.id), user);
    if (user.role !== 'admin') assertAuthor(post, user);
    if (!(await deletePost(pool, post.id))) throw notFound();
    res.status(204).end();
  });

  app.post('/posts/:id/publish', auth.required, async (req, res) => {
    const user = requireUser(res);
    const post = await loadVisiblePost(parseId(req.params.id), user);
    assertAuthor(post, user);
    const published = await publishPost(pool, post.id, user.id);
    if (!published) {
      await loadVisiblePost(post.id, user); // 404, якщо пост тим часом видалили
      throw new HttpError(409, 'Пост уже опубліковано');
    }
    res.json(published);
  });

  app.use(() => {
    throw notFound();
  });
  app.use(errorHandler);

  return app;
}
