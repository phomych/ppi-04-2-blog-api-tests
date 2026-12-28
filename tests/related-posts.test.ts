import { getRelatedPosts } from '../src/posts.js';
import { createPost, pool, resetDatabase } from './helpers.js';

beforeEach(resetDatabase);
afterAll(() => pool.end());

const related = async (id: number, limit = 10) =>
  (await getRelatedPosts(pool, id, limit)).map((post) => post.title);

describe('getRelatedPosts', () => {
  it('повертає пости зі спільними тегами, спершу найсхожіші', async () => {
    const { id } = await createPost({ title: 'Карпати', tags: ['гори', 'зима', 'лижі'] });
    await createPost({ title: 'Один спільний тег', tags: ['гори'] });
    await createPost({ title: 'Два спільні теги', tags: ['лижі', 'гори', 'спорт'] });
    await createPost({ title: 'Нічого спільного', tags: ['море'] });

    expect(await related(id)).toEqual(['Два спільні теги', 'Один спільний тег']);
  });
});
