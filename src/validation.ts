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

export function parseRelatedLimit(value: unknown): number {
  return value === undefined ? 5 : parsePositiveInt(value, 'limit', 20);
}
