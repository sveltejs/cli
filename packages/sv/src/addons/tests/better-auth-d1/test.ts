import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';
import betterAuth from '../../better-auth.ts';
import drizzle from '../../drizzle.ts';
import sveltekitAdapter from '../../sveltekit-adapter.ts';
import { setupTest } from '../_setup/suite.ts';

const { test, testCases } = setupTest(
	{ drizzle, betterAuth, sveltekitAdapter },
	{
		kinds: [
			{
				type: 'd1',
				options: {
					'sveltekit-adapter': { adapter: 'cloudflare' },
					drizzle: { database: 'd1' },
					'better-auth': { demo: ['password'] }
				}
			},
			{
				type: 'd1-no-adapter',
				options: {
					'sveltekit-adapter': { adapter: 'auto' },
					drizzle: { database: 'd1' },
					'better-auth': { demo: ['password'] }
				}
			},
			{
				type: 'cloudflare-libsql',
				options: {
					'sveltekit-adapter': { adapter: 'cloudflare' },
					drizzle: { database: 'sqlite', sqlite: 'libsql' },
					'better-auth': { demo: ['password', 'github'] }
				}
			}
		],
		filter: (addonTestCase) => addonTestCase.variant.includes('kit'),
		browser: false
	}
);

const findFile = (cwd: string, names: string[]) =>
	names.map((name) => join(cwd, name)).find((file) => existsSync(file))!;

test.concurrent.for(testCases)('better-auth $kind.type $variant', (testCase, { ...ctx }) => {
	const cwd = ctx.cwd(testCase);
	const d1 = testCase.kind.type.startsWith('d1');

	const cloudflareConfig = readFileSync(join(cwd, 'cloudflare.config.ts'), 'utf8');
	expect(cloudflareConfig).toMatch(/import \{[^}]*\bbindings\b[^}]*\} from ['"]cf\/config['"]/);
	expect(cloudflareConfig).toContain('ORIGIN: bindings.secret()');
	expect(cloudflareConfig).toContain('BETTER_AUTH_SECRET: bindings.secret()');

	const pkg = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
	expect(pkg.devDependencies).toHaveProperty('cf');

	if (!d1) {
		expect(cloudflareConfig).not.toContain('DB:');
		expect(cloudflareConfig).toContain('GITHUB_CLIENT_ID: bindings.secret()');
		expect(cloudflareConfig).toContain('GITHUB_CLIENT_SECRET: bindings.secret()');
		return;
	}

	expect(cloudflareConfig).toContain('DB: bindings.d1()');

	const auth = readFileSync(
		findFile(cwd, ['src/lib/server/auth.ts', 'src/lib/server/auth.js']),
		'utf8'
	);
	expect(auth).toMatch(/import \{ env \} from ['"]cloudflare:workers['"]/);
	expect(auth).toContain('= env.DB');

	const hooks = readFileSync(findFile(cwd, ['src/hooks.server.ts', 'src/hooks.server.js']), 'utf8');
	expect(hooks).not.toContain('cloudflare:workers');
	expect(hooks).toMatch(/if \(building\) return resolve\(event\);[\s\S]*createAuth\(\)/);
	expect(hooks).not.toContain('event.platform');
});
