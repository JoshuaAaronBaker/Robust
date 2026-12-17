import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, copyFileSync, cpSync, rmSync } from 'node:fs';
import { build } from 'esbuild';
// Local .env files must never enter a hosted artifact. Build in an isolated checkout/CI.
if (['.env', '.env.local', '.env.production', '.env.production.local'].some(existsSync)) {
  throw new Error('Build AWS artifacts in a clean checkout without local environment files. See docs/aws-pilot.md.');
}
const env = { ...process.env, NEXT_DIST_DIR: '.next', DEPLOYMENT_ENV: 'build', AUTH_MODE: 'password' };
delete env.DATABASE_URL; delete env.AUTH_SECRET; delete env.DB_DRIVER;
const result = spawnSync('node_modules/.bin/open-next', ['build'], { env, stdio: 'inherit' });
if (result.status !== 0) process.exit(result.status ?? 1);
const server = '.open-next/server-functions/default';
if (!existsSync(`${server}/index.mjs`)) throw new Error('Unexpected OpenNext output; deployment stopped');
await build({ entryPoints: ['infra/aws/bootstrap.mjs'], outfile: `${server}/bootstrap.mjs`, bundle: true, platform: 'node', format: 'esm', target: 'node24', external: ['./index.mjs'], banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
rmSync('.aws-build/operator', { recursive: true, force: true }); mkdirSync('.aws-build/operator', { recursive: true });
await build({ entryPoints: ['infra/aws/operator.ts'], outfile: '.aws-build/operator/index.mjs', bundle: true, platform: 'node', format: 'esm', target: 'node24', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
cpSync('drizzle', '.aws-build/operator/drizzle', { recursive: true });
// Keep the brand available for server-generated PDFs regardless of adapter tracing.
mkdirSync(`${server}/public/branding`, { recursive: true });
copyFileSync('public/branding/rave-logo.png', `${server}/public/branding/rave-logo.png`);
console.log('AWS application and operator artifacts are ready.');
