import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';
import drizzle from '../../drizzle.ts';
import sveltekitAdapter from '../../sveltekit-adapter.ts';
import { setupTest } from '../_setup/suite.ts';

const { test, testCases } = setupTest(
	{ drizzle, sveltekitAdapter },
	{
		kinds: [
			{
				type: 'd1',
				options: {
					'sveltekit-adapter': { adapter: 'cloudflare' },
					drizzle: { database: 'd1' }
				}
			},
			{
				type: 'd1-auto',
				options: {
					'sveltekit-adapter': { adapter: 'auto' },
					drizzle: { database: 'd1' }
				}
			}
		],
		filter: (addonTestCase) => addonTestCase.variant.includes('kit'),
		browser: false
	}
);

const findFile = (cwd: string, names: string[]) =>
	names.map((name) => join(cwd, name)).find((file) => existsSync(file))!;

test.concurrent.for(testCases)('drizzle $kind.type $variant', (testCase, { ...ctx }) => {
	const cwd = ctx.cwd(testCase);
	const ts = testCase.variant.endsWith('ts');

	const db = readFileSync(
		findFile(cwd, [`src/lib/server/db/index.ts`, `src/lib/server/db/index.js`]),
		'utf8'
	);
	expect(db).toMatch(/import \{ drizzle \} from ['"]drizzle-orm\/d1['"]/);
	expect(db).toContain('drizzle(d1, { schema })');

	const drizzleConfig = readFileSync(join(cwd, `drizzle.config.${ts ? 'ts' : 'js'}`), 'utf8');
	expect(drizzleConfig).toContain("dialect: 'sqlite'");
	expect(drizzleConfig).toContain("driver: 'd1-http'");

	if (testCase.kind.type === 'd1-auto') {
		expect(existsSync(join(cwd, 'cloudflare.config.ts'))).toBe(false);
		expect(db).not.toContain('cloudflare:workers');
		expect(db).not.toContain('= env.DB');
		return;
	}

	const cloudflareConfig = readFileSync(join(cwd, 'cloudflare.config.ts'), 'utf8');
	expect(cloudflareConfig).toMatch(/import \{[^}]*\bbindings\b[^}]*\} from ['"]cf\/config['"]/);
	expect(cloudflareConfig).toContain('DB: bindings.d1()');

	const pkg = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
	expect(pkg.devDependencies).toHaveProperty('cf');

	expect(db).toMatch(/import \{ env \} from ['"]cloudflare:workers['"]/);
	expect(db).toContain('= env.DB');
});
