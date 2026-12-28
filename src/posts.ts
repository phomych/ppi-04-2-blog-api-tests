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

export async function getRelatedPosts(pool: Pool, postId: number, limit: number): Promise<Post[]> {
  const { rows } = await pool.query<Post>(
    `SELECT ${COLUMNS}
     FROM posts, (SELECT id AS source_id, tags AS source_tags FROM posts WHERE id = $1) AS source
     WHERE id <> source_id AND status = 'published' AND tags && source_tags
     ORDER BY
       cardinality(ARRAY(SELECT unnest(tags) INTERSECT SELECT unnest(source_tags))) DESC,
       created_at DESC, id DESC
     LIMIT $2`,
    [postId, limit],
  );
  return rows;
}
