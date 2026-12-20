import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';
import migration from './index.ts';

const library = {
	name: 'library',
	version: '1.0.0',
	dependencies: { '@sveltejs/package': '^3.0.0' }
};

test.each(['^3.0.0', '^4.2.0', '<5', 'latest', undefined])(
	'requires Svelte 5 before migrating Svelte %s',
	(svelte) => {
		const pkg = { ...library, devDependencies: svelte ? { svelte } : undefined };
		expect(() =>
			migration.setup({ cwd: '.', dependencyVersion: () => undefined, pkg, requires: vi.fn() })
		).toThrow('sv migrate svelte-5');
	}
);

test('accepts a library with Svelte 5 as a peer dependency', () => {
	const pkg = { ...library, peerDependencies: { svelte: '^5.0.0' } };
	expect(() =>
		migration.setup({ cwd: '.', dependencyVersion: () => undefined, pkg, requires: vi.fn() })
	).not.toThrow();
});

test('requires the TypeScript migration before upgrading a library using svelte-check', () => {
	const requires = vi.fn();
	const pkg = {
		...library,
		devDependencies: { svelte: '^5.0.0', typescript: '^6.0.0', 'svelte-check': '^4.8.1' }
	};
	migration.setup({ cwd: '.', dependencyVersion: () => undefined, pkg, requires });
	expect(requires).toHaveBeenCalledWith('typescript-7');

	requires.mockClear();
	pkg.devDependencies.typescript = '^7.1.0';
	migration.setup({ cwd: '.', dependencyVersion: () => undefined, pkg, requires });
	expect(requires).not.toHaveBeenCalled();
});

function setupWithConfig(source: string, file = 'svelte.config.js') {
	const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-package-4-'));
	onTestFinished(() => fs.rmSync(cwd, { recursive: true, force: true }));
	fs.writeFileSync(path.join(cwd, file), source);
	const pkg = { ...library, devDependencies: { svelte: '^5.0.0' } };
	return () => migration.setup({ cwd, dependencyVersion: () => undefined, pkg, requires: vi.fn() });
}

test.each([
	'preprocess()',
	'preprocess({ scss: true })',
	'preprocess({ typescript: true })',
	'[other(), preprocess({ typescript: {} })]'
])('blocks TypeScript preprocessing with %s', (expression) => {
	const setup = setupWithConfig(`import preprocess from 'svelte-preprocess';
			const config = { preprocess: ${expression} };
			export default config;`);
	expect(setup).toThrow(/svelte\.config\.js.*typescript: false.*vitePreprocess/);
});

test('detects aliased sveltePreprocess in the SvelteKit Vite plugin', () => {
	const setup = setupWithConfig(
		`import { sveltePreprocess as prep } from 'svelte-preprocess';
		import { sveltekit } from '@sveltejs/kit/vite';
		export default { plugins: [sveltekit({ preprocess: prep() })] };`,
		'vite.config.ts'
	);
	expect(setup).toThrow(/vite\.config\.ts.*typescript: false.*prep\(\)/);
});

test('detects sveltePreprocess in the standalone Svelte Vite plugin', () => {
	const setup = setupWithConfig(
		`import { defineConfig } from 'vite';
		import { sveltePreprocess } from 'svelte-preprocess';
		import { svelte as plugin } from '@sveltejs/vite-plugin-svelte';
		const plugins = [plugin({ preprocess: sveltePreprocess() })];
		export default defineConfig({ plugins });`,
		'vite.config.js'
	);
	expect(setup).toThrow(/vite\.config\.js.*typescript: false/);
});

test('detects the standalone TypeScript preprocessor', () => {
	const setup = setupWithConfig(`import { typescript } from 'svelte-preprocess';
		export default { preprocess: typescript() };`);
	expect(setup).toThrow('Remove typescript()');
});

test.each([
	'sveltePreprocess({ typescript: false })',
	'[scss(), vitePreprocess()]',
	'sveltePreprocess(options)',
	'sveltePreprocess({ ...options })',
	'sveltePreprocess({ typescript: enabled })'
])('leaves disabled, unrelated or dynamic preprocessing alone: %s', (expression) => {
	const setup = setupWithConfig(`import { sveltePreprocess, scss } from 'svelte-preprocess';
			export default { preprocess: ${expression} };`);
	expect(setup).not.toThrow();
});

test('rejects projects without @sveltejs/package', () => {
	const pkg = { ...library, dependencies: { svelte: '^5.0.0' } };
	expect(() =>
		migration.setup({ cwd: '.', dependencyVersion: () => undefined, pkg, requires: vi.fn() })
	).toThrow('@sveltejs/package');
});
