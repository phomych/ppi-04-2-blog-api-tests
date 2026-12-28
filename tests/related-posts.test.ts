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

  it('не показує чернетки', async () => {
    const { id } = await createPost({ tags: ['гори'] });
    await createPost({ title: 'Чернетка', tags: ['гори'], status: 'draft' });

    expect(await related(id)).toEqual([]);
  });

  it('за однакової схожості спершу новіші, не більше ніж limit', async () => {
    const { id } = await createPost({ tags: ['гори'] });
    for (const title of ['Перший', 'Другий', 'Третій']) await createPost({ title, tags: ['гори'] });

    expect(await related(id, 2)).toEqual(['Третій', 'Другий']);
  });

  it('повертає порожній список для поста без тегів і для неіснуючого', async () => {
    const { id } = await createPost();
    await createPost({ tags: ['гори'] });

    expect(await related(id)).toEqual([]);
    expect(await related(999)).toEqual([]);
  });
});
