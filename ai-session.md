# Сесія роботи з ШІ

Промпт і відповідь скопійовано без змін. API написав Claude Sonnet 5.6. Тести, функцію `getRelatedPosts` і GitHub Actions зробив агент Claude Code (Opus 5.6).

## API блогу

### Промпт

~~~~text
[РОЛЬ] Ти досвідчений Node.js/TypeScript розробник.

[КОНТЕКСТ] Навчальний API блогу. Node.js 20, TypeScript strict, Express 5, pg, jsonwebtoken, PostgreSQL 16. TypeScript виконується через @swc/jest у тестах і компілюється tsc для запуску (module nodenext, імпорти з розширенням .js). Реєстрації та входу в цьому сервісі немає: він лише перевіряє JWT (HS256, секрет JWT_SECRET, sub = id користувача, claim role = user або admin).

Домовленість про API (помилки мають вигляд { "error": "текст українською" }):

| Запит | Доступ | Успіх |
|---|---|---|
| POST /posts: title, content, tags[], status (draft або published, типово draft) | з токеном | 201, пост |
| GET /posts?page=1&limit=20&tag=...&status=... | усі | 200, { items, total, page, limit }, нові спочатку |
| GET /posts/:id | усі | 200, пост |
| PUT /posts/:id: title, content, tags | лише автор | 200, пост |
| DELETE /posts/:id | автор або admin | 204 |
| POST /posts/:id/publish | лише автор | 200, пост; для вже опублікованого 409 |

Пост: { id, authorId, title, content, tags, status, createdAt, updatedAt }. id цілий, authorId рядок.
Чернетку бачить лише її автор та admin: для інших вона дає 404 і не потрапляє у список.

[ЗАВДАННЯ] Напиши db/schema.sql, src/app.ts (createApp(pool), сервер не запускає), src/posts.ts (запити до бази), src/auth.ts, src/validation.ts, src/server.ts.

[ВИМОГИ]
- Підключення до бази передається в createApp, щоб тести могли використати свою базу.
- Теги зберігаються без повторів, у нижньому регістрі, до 10 штук.
- 400 для неправильних даних, 401 без дійсного токена, 403 для чужого видимого поста, 404, 409, 500 без подробиць.
- limit від 1 до 100.

[ОБМЕЖЕННЯ] SQL лише з параметрами. Без ORM та інших бібліотек. Функцію пошуку схожих постів не додавай: вона розроблятиметься окремо.

[ФОРМАТ ВІДПОВІДІ] Кожен файл в окремому блоці коду з назвою в заголовку. Наприкінці короткий список рішень, які варто перевірити.
~~~~

### Відповідь ШІ (без змін)

~~~~markdown
## db/schema.sql

```sql
CREATE TABLE IF NOT EXISTS posts (
  id         integer     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  author_id  text        NOT NULL CHECK (author_id <> ''),
  title      text        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  content    text        NOT NULL CHECK (char_length(content) BETWEEN 1 AND 50000),
  tags       text[]      NOT NULL DEFAULT '{}' CHECK (cardinality(tags) <= 10),
  status     text        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS posts_created_at_idx ON posts (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS posts_tags_idx ON posts USING gin (tags);
```

## src/validation.ts

```ts
export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type PostStatus = 'draft' | 'published';

export interface PostFields {
  title: string;
  content: string;
  tags: string[];
}

export interface NewPost extends PostFields {
  status: PostStatus;
}

export interface ListQuery {
  page: number;
  limit: number;
  tag: string | null;
  status: PostStatus | null;
}

const MAX_TITLE = 200;
const MAX_CONTENT = 50_000;
const MAX_TAG = 50;
const MAX_TAGS = 10;
const MAX_INT = 2_147_483_647;

function fail(message: string): never {
  throw new HttpError(400, message);
}

function parseText(value: unknown, name: string, max: number): string {
  if (typeof value !== 'string') fail(`Поле ${name} має бути рядком`);
  if (value.trim() === '') fail(`Поле ${name} не може бути порожнім`);
  if (value.length > max) fail(`Поле ${name} не може бути довшим за ${max} символів`);
  // PostgreSQL не приймає нульовий байт у text
  if (value.includes('\0')) fail(`Поле ${name} містить недопустимий символ`);
  return value;
}

function parseTag(value: unknown): string {
  return parseText(value, 'tag', MAX_TAG).trim().toLowerCase();
}

function parseTags(value: unknown): string[] {
  if (!Array.isArray(value)) fail('Поле tags має бути масивом рядків');
  const tags = [...new Set(value.map((item: unknown) => parseTag(item)))];
  if (tags.length > MAX_TAGS) fail(`Можна вказати не більше ${MAX_TAGS} тегів`);
  return tags;
}

function parseStatus(value: unknown): PostStatus {
  if (value !== 'draft' && value !== 'published') {
    fail('Поле status має бути draft або published');
  }
  return value;
}

function parseObject(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    fail('Тіло запиту має бути JSON-обʼєктом');
  }
  return body as Record<string, unknown>;
}

function parsePositiveInt(value: unknown, name: string, max: number): number {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    fail(`Параметр ${name} має бути цілим числом`);
  }
  const number = Number(value);
  if (number < 1 || number > max) fail(`Параметр ${name} має бути від 1 до ${max}`);
  return number;
}

export function parseId(value: unknown): number {
  return parsePositiveInt(value, 'id', MAX_INT);
}

export function parseUpdate(body: unknown): PostFields {
  const data = parseObject(body);
  return {
    title: parseText(data.title, 'title', MAX_TITLE).trim(),
    content: parseText(data.content, 'content', MAX_CONTENT),
    tags: parseTags(data.tags),
  };
}

export function parseCreate(body: unknown): NewPost {
  const data = parseObject(body);
  const fields = parseUpdate({ ...data, tags: data.tags === undefined ? [] : data.tags });
  const status = data.status === undefined ? 'draft' : parseStatus(data.status);
  return { ...fields, status };
}

export function parseListQuery(query: Record<string, unknown>): ListQuery {
  const { page, limit, tag, status } = query;
  return {
    page: page === undefined ? 1 : parsePositiveInt(page, 'page', MAX_INT),
    limit: limit === undefined ? 20 : parsePositiveInt(limit, 'limit', 100),
    tag: tag === undefined ? null : parseTag(tag),
    status: status === undefined ? null : parseStatus(status),
  };
}
```

## src/auth.ts

```ts
import type { RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import { HttpError } from './validation.js';

export interface AuthUser {
  id: string;
  role: 'user' | 'admin';
}

function unauthorized(): HttpError {
  return new HttpError(401, 'Потрібен дійсний токен');
}

function readUser(header: string, secret: string): AuthUser {
  const token = /^Bearer +(\S+)$/i.exec(header)?.[1];
  if (!token) throw unauthorized();

  let payload: unknown;
  try {
    payload = jwt.verify(token, secret, { algorithms: ['HS256'] });
  } catch {
    throw unauthorized();
  }
  if (typeof payload !== 'object' || payload === null) throw unauthorized();

  const { sub, role } = payload as Record<string, unknown>;
  if (typeof sub !== 'string' || sub === '') throw unauthorized();
  if (role !== 'user' && role !== 'admin') throw unauthorized();
  return { id: sub, role };
}

export function createAuth(secret: string): {
  optional: RequestHandler;
  required: RequestHandler;
} {
  return {
    optional: (req, res, next) => {
      const header = req.headers.authorization;
      res.locals.user = header === undefined ? null : readUser(header, secret);
      next();
    },
    required: (req, res, next) => {
      const header = req.headers.authorization;
      if (header === undefined) throw unauthorized();
      res.locals.user = readUser(header, secret);
      next();
    },
  };
}

export function currentUser(res: Response): AuthUser | null {
  return (res.locals.user as AuthUser | null | undefined) ?? null;
}

export function requireUser(res: Response): AuthUser {
  const user = currentUser(res);
  if (!user) throw unauthorized();
  return user;
}
```

## src/posts.ts

```ts
import type { Pool } from 'pg';
import type { AuthUser } from './auth.js';
import type { ListQuery, NewPost, PostFields, PostStatus } from './validation.js';

export interface Post {
  id: number;
  authorId: string;
  title: string;
  content: string;
  tags: string[];
  status: PostStatus;
  createdAt: Date;
  updatedAt: Date;
}

const COLUMNS = `
  id, author_id AS "authorId", title, content, tags, status,
  created_at AS "createdAt", updated_at AS "updatedAt"
`;

export async function createPost(pool: Pool, authorId: string, post: NewPost): Promise<Post> {
  const { rows } = await pool.query<Post>(
    `INSERT INTO posts (author_id, title, content, tags, status)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING ${COLUMNS}`,
    [authorId, post.title, post.content, post.tags, post.status],
  );
  return rows[0]!;
}

export async function findPost(pool: Pool, id: number): Promise<Post | null> {
  const { rows } = await pool.query<Post>(`SELECT ${COLUMNS} FROM posts WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

export async function listPosts(
  pool: Pool,
  query: ListQuery,
  viewer: AuthUser | null,
): Promise<{ items: Post[]; total: number }> {
  const where = `
    WHERE (status = 'published' OR $1::boolean OR author_id = $2::text)
      AND ($3::text IS NULL OR tags @> ARRAY[$3::text])
      AND ($4::text IS NULL OR status = $4::text)
  `;
  const params = [viewer?.role === 'admin', viewer?.id ?? null, query.tag, query.status];
  const offset = (query.page - 1) * query.limit;

  const [items, count] = await Promise.all([
    pool.query<Post>(
      `SELECT ${COLUMNS} FROM posts ${where}
       ORDER BY created_at DESC, id DESC
       LIMIT $5 OFFSET $6`,
      [...params, query.limit, offset],
    ),
    pool.query<{ total: number }>(`SELECT count(*)::int AS total FROM posts ${where}`, params),
  ]);
  return { items: items.rows, total: count.rows[0]!.total };
}

export async function updatePost(
  pool: Pool,
  id: number,
  authorId: string,
  fields: PostFields,
): Promise<Post | null> {
  const { rows } = await pool.query<Post>(
    `UPDATE posts SET title = $3, content = $4, tags = $5, updated_at = now()
     WHERE id = $1 AND author_id = $2
     RETURNING ${COLUMNS}`,
    [id, authorId, fields.title, fields.content, fields.tags],
  );
  return rows[0] ?? null;
}

// Умова status = 'draft' не дає двом одночасним запитам опублікувати пост двічі
export async function publishPost(pool: Pool, id: number, authorId: string): Promise<Post | null> {
  const { rows } = await pool.query<Post>(
    `UPDATE posts SET status = 'published', updated_at = now()
     WHERE id = $1 AND author_id = $2 AND status = 'draft'
     RETURNING ${COLUMNS}`,
    [id, authorId],
  );
  return rows[0] ?? null;
}

export async function deletePost(pool: Pool, id: number): Promise<boolean> {
  const { rowCount } = await pool.query('DELETE FROM posts WHERE id = $1', [id]);
  return rowCount === 1;
}
```

## src/app.ts

```ts
import express from 'express';
import type { ErrorRequestHandler, Express } from 'express';
import type { Pool } from 'pg';
import { createAuth, currentUser, requireUser, type AuthUser } from './auth.js';
import {
  createPost,
  deletePost,
  findPost,
  listPosts,
  publishPost,
  updatePost,
  type Post,
} from './posts.js';
import { HttpError, parseCreate, parseId, parseListQuery, parseUpdate } from './validation.js';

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
```

## src/server.ts

```ts
import pg from 'pg';
import { createApp } from './app.js';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
pool.on('error', (error) => console.error('Помилка зʼєднання з базою', error));

const port = Number(process.env.PORT ?? 3000);
const server = createApp(pool).listen(port, (error?: Error) => {
  if (error) throw error;
  console.log(`Сервер слухає порт ${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(() => void pool.end());
  });
}
```

## Що варто перевірити

Код я не компілював і не запускав.

1. **PUT замінює пост повністю:** `title`, `content` і `tags` обовʼязкові. Зайві поля, зокрема `status`, ігноруються.
2. **Недійсний токен на публічних GET** дає 401, а не анонімний доступ.
3. **Токени без `exp`** приймаються. Якщо термін дії обовʼязковий, це треба перевіряти окремо.
4. **Обмеження довжини я обрав сам:** заголовок 200, вміст 50 000, тег 50 символів.
5. **Коди помилок:** нечисловий `id` дає 400, завелике тіло теж 400 (не 413).
6. **Запуск:** база береться з `DATABASE_URL` або стандартних змінних `PG*`, порт із `PORT`. `schema.sql` не змінює вже наявну таблицю.
7. **Jest та імпорти з `.js`:** якщо тести не знаходять модулі, додайте в конфіг `moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' }`.
~~~~

## Критичний аналіз

Код API зібрався й запрацював без змін. Після відповіді до нього додано лише функцію `getRelatedPosts` та її маршрут.

ШІ сам назвав сім місць, які варто перевірити. Ось що з ними вирішено:

| Зауваження ШІ | Рішення |
|---|---|
| PUT замінює пост повністю | Залишено: так працює PUT. Є тест, що статус при цьому не змінюється |
| Неправильний токен на публічних GET дає 401 | Залишено: клієнт одразу бачить, що токен зіпсований |
| Токени без строку дії приймаються | Залишено: токени видає інший сервіс. Для справжнього проєкту строк має бути обов'язковим |
| Обмеження довжини обрано довільно | Залишено, у завданні обмежень немає |
| Завелике тіло дає 400, а не 413 | Залишено, для клієнта це теж помилка запиту |
| База береться з `DATABASE_URL` | Використано в тестах і GitHub Actions |
| Jest може не знайти імпорти з `.js` | Підтвердилося, у `jest.config.js` додано `moduleNameMapper` |

### Чи можна довіряти тестам

Код API навмисно зіпсовано 27 способами: прибрано перевірку автора, показано чужі чернетки, зламано сторінки тощо. Спочатку тести помітили 24 поломки. Три пропущені показали, чого бракувало:

- токен має перевірятися до розбору тіла запиту;
- токен із невідомою роллю треба відхиляти;
- `updatedAt` має змінюватися після оновлення поста.

Після додавання цих тестів помічено всі 27.
