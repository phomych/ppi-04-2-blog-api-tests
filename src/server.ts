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
