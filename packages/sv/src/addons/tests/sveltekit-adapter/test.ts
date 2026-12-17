import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';
import sveltekitAdapter from '../../sveltekit-adapter.ts';
import { setupTest } from '../_setup/suite.ts';

const addonId = sveltekitAdapter.id;
const { test, testCases } = setupTest(
	{ [addonId]: sveltekitAdapter },
	{
		kinds: [
			{ type: 'node', options: { [addonId]: { adapter: 'node' } } },
			{ type: 'auto', options: { [addonId]: { adapter: 'auto' } } },
			{ type: 'cloudflare', options: { [addonId]: { adapter: 'cloudflare' } } },
			{ type: 'static', options: { [addonId]: { adapter: 'static' } } }
		],
		filter: (addonTestCase) => addonTestCase.variant.includes('kit'),
		browser: false,
		install: false
	}
);

test.concurrent.for(testCases)('adapter $kind.type $variant', (testCase, { ...ctx }) => {
	const cwd = ctx.cwd(testCase);

	// config lives in vite.config.ts (ts) or vite.config.js (js)
	const viteConfig = ['vite.config.ts', 'vite.config.js']
		.map((name) => join(cwd, name))
		.find((file) => existsSync(file))!;

	const readme = join(cwd, 'README.md');
	if (existsSync(readme)) {
		const hasHint = readFileSync(readme, 'utf8').includes('/docs/kit/adapters');
		expect(hasHint).toBe(testCase.kind.type === 'auto');
	}

	if (testCase.kind.type === 'node') {
		expect(readFileSync(viteConfig, 'utf8')).not.toMatch('adapter-auto');
		expect(readFileSync(viteConfig, 'utf8')).not.toMatch(
			'adapter-auto only supports some environments'
		);
	} else if (testCase.kind.type === 'auto') {
		expect(readFileSync(viteConfig, 'utf8')).toMatch('adapter-auto');
		expect(readFileSync(viteConfig, 'utf8')).toMatch(
			'adapter-auto only supports some environments'
		);
	} else if (testCase.kind.type === 'cloudflare') {
		expect(readFileSync(viteConfig, 'utf8')).toMatch('adapter-cloudflare');
		expect(existsSync(join(cwd, 'wrangler.jsonc'))).toBe(false);
		expect(existsSync(join(cwd, 'cloudflare.config.ts'))).toBe(false);

		const pkg = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
		expect(pkg.devDependencies).not.toHaveProperty('cf');
		expect(pkg.devDependencies).not.toHaveProperty('wrangler');
		expect(pkg.scripts.preview).toBe('vite preview');
		expect(pkg.scripts.gen).toBeUndefined();

		const typeConfig = ['tsconfig.json', 'jsconfig.json']
			.map((name) => join(cwd, name))
			.find((file) => existsSync(file));
		if (typeConfig) {
			expect(readFileSync(typeConfig, 'utf8')).toContain('.cloudflare/types');
		}
	} else if (testCase.kind.type === 'static') {
		const layout = ['src/routes/+layout.ts', 'src/routes/+layout.js']
			.map((name) => join(cwd, name))
			.find((file) => existsSync(file))!;
		expect(readFileSync(layout, 'utf8')).toMatch('export const prerender = true');
	}
});
