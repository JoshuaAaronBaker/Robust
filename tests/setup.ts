import { tmpdir } from 'node:os';
import path from 'node:path';
import { config } from 'dotenv';
config({ path: '.env.test.local', quiet: true });
const url = process.env.TEST_DATABASE_URL;
if (!url || !/^robust_test(?:_[a-z0-9_]+)?$/.test(new URL(url).pathname.slice(1))) {
  throw new Error('Tests require TEST_DATABASE_URL pointing to a disposable robust_test database. The application database is never used.');
}
process.env.DATABASE_URL = url;
process.env.DEPLOYMENT_ENV = 'test';
process.env.DOCUMENT_ROOT ??= path.join(tmpdir(), 'robust-test-documents');
