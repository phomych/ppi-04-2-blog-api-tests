// У GitHub Actions адресу бази задає workflow, локально це база з docker-compose.test.yml
process.env.DATABASE_URL ??= 'postgresql://postgres:test@127.0.0.1:55432/testdb';
process.env.JWT_SECRET = 'secret-only-for-tests';
