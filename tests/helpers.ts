import { readFileSync } from 'node:fs';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import request from 'supertest';
import { createApp } from '../src/app.js';

// Тести очищають таблицю, тому працюють лише з базою testdb
if (new URL(process.env.DATABASE_URL!).pathname !== '/testdb') {
  throw new Error('DATABASE_URL має вказувати на тестову базу testdb');
}

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
export const api = request(createApp(pool));

// Кожен тест починає з порожньої таблиці й нумерації з 1
export async function resetDatabase(): Promise<void> {
  await pool.query(readFileSync('db/schema.sql', 'utf8'));
  await pool.query('TRUNCATE posts RESTART IDENTITY');
}

export function bearer(id: string, role = 'user', secret = process.env.JWT_SECRET!): string {
  return `Bearer ${jwt.sign({ role }, secret, { subject: id, expiresIn: '5m' })}`;
}

export const anna = bearer('anna');
export const bohdan = bearer('bohdan');
export const admin = bearer('root', 'admin');

export async function createPost(fields: object = {}, author = anna) {
  const { body } = await api
    .post('/posts')
    .set('Authorization', author)
    .send({ title: 'Пост', content: 'Текст', status: 'published', ...fields })
    .expect(201);
  return body as { id: number; tags: string[]; status: string };
}
