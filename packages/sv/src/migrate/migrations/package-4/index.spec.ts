import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadPackageJson, type Package } from '@sveltejs/sv-utils';
import { expect, onTestFinished, test, vi } from 'vitest';
import { prepareSvApi } from '../../../core/engine.ts';
import { createWorkspace } from '../../../core/workspace.ts';
import migration from './index.ts';
import packageJson from './tasks/package-json.ts';

const library = {
	name: 'library',
	version: '1.0.0',
	dependencies: { '@sveltejs/package': '^3.0.0' }
};

function setup(pkg: Package, cwd = '.', requires = vi.fn()) {
	const dependencyVersion = (name: string) =>
		pkg.dependencies?.[name] ?? pkg.devDependencies?.[name];
	return migration.setup({ cwd, pkg, dependencyVersion, requires });
}

test.each(['^3.0.0', '^4.2.0', '<5', 'latest', undefined])(
	'requires Svelte 5 before migrating Svelte %s',
	async (svelte) => {
		const pkg = { ...library, devDependencies: svelte ? { svelte } : undefined };
		await expect(setup(pkg)).rejects.toThrow('sv migrate svelte-5');
	}
);

test('accepts a library with Svelte 5 as a peer dependency', async () => {
	const pkg = { ...library, peerDependencies: { svelte: '^5.0.0' } };
	await expect(setup(pkg)).resolves.toBeUndefined();
});

test.each(['^6.0.0', '^7.1.0'])(
	'requires the mapper for svelte-check even if TypeScript was upgraded separately (%s)',
	async (typescript) => {
		const requires = vi.fn();
		const pkg = {
			...library,
			devDependencies: { svelte: '^5.0.0', typescript, 'svelte-check': '^4.8.1' }
		};
		await setup(pkg, '.', requires);
		expect(requires).toHaveBeenCalledWith('typescript-7');
	}
);

test('requires TypeScript 7 compatible Kit for svelte-kit sync even without svelte-check', async () => {
	const requires = vi.fn();
	const pkg = {
		...library,
		devDependencies: { svelte: '^5.57.3', typescript: '^6.0.3', '@sveltejs/kit': '^3.2.0' }
	};
	await setup(pkg, '.', requires);
	expect(requires).toHaveBeenCalledWith('typescript-7');

	requires.mockClear();
	pkg.devDependencies['@sveltejs/kit'] = '^3.5.0';
	await setup(pkg, '.', requires);
	expect(requires).not.toHaveBeenCalled();
});

function tempDir() {
	const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-package-4-'));
	onTestFinished(() => fs.rmSync(cwd, { recursive: true, force: true }));
	return cwd;
}

test('defers entry point edits until confirmation and migrates other members of the same catalog', async () => {
	const cwd = tempDir();
	const pkg = {
		...library,
		dependencies: { '@sveltejs/package': 'catalog:' },
		devDependencies: { svelte: 'catalog:', typescript: 'catalog:' },
		exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } }
	};
	const manifest = path.join(cwd, 'package.json');
	fs.writeFileSync(manifest, JSON.stringify(pkg));
	fs.writeFileSync(
		path.join(cwd, 'pnpm-workspace.yaml'),
		`catalog:
  svelte: ^5.59.0
  '@sveltejs/package': ^3.0.0
  typescript: ^6.0.0
`
	);
	async function run(confirm: boolean, directory = cwd) {
		const workspace = await createWorkspace({ cwd: directory, packageManager: 'pnpm' });
		await migration.setup({
			...workspace,
			pkg: loadPackageJson(directory).data,
			requires: vi.fn()
		});
		const { sv, finalize } = prepareSvApi(workspace, {
			deferWrites: packageJson.deferWrites,
			confirmCatalogUpdates: () => confirm
		});
		await packageJson.run({ ...workspace, sv });
		return finalize();
	}
	await expect(run(false)).rejects.toThrow('Catalog update cancelled');
	expect(fs.readFileSync(manifest, 'utf8')).toBe(JSON.stringify(pkg));
	await run(true);
	const workspace = await createWorkspace({ cwd, packageManager: 'pnpm' });
	expect(workspace.dependencyVersion('@sveltejs/package')).toBe('4.0.0');
	expect(workspace.dependencyVersion('typescript')).toBe('7.1.0');
	expect(JSON.parse(fs.readFileSync(manifest, 'utf8'))).toEqual({
		...pkg,
		exports: { '.': { types: './dist/types/index.d.ts', default: './dist/src/index.js' } }
	});
	const migrated = fs.readFileSync(manifest, 'utf8');
	await run(false);
	expect(fs.readFileSync(manifest, 'utf8')).toBe(migrated);

	// The catalog is already on v4, but another member still uses the flat layout.
	const member = path.join(cwd, 'member');
	const file = path.join(member, 'package.json');
	for (const dir of ['types', 'src']) {
		const input = path.join(member, 'src/lib', dir);
		fs.mkdirSync(input, { recursive: true });
		fs.writeFileSync(path.join(input, 'index.ts'), 'export const value = 1;');
	}
	fs.writeFileSync(
		file,
		JSON.stringify({
			...pkg,
			exports: {
				'./options': { types: './dist/types/index.d.ts', default: './dist/types/index.js' },
				'./helper': './dist/src/index.js'
			}
		})
	);
	await run(false, member);
	const result = fs.readFileSync(file, 'utf8');
	expect(JSON.parse(result).exports).toEqual({
		'./options': { types: './dist/types/types/index.d.ts', default: './dist/src/types/index.js' },
		'./helper': { types: './dist/types/src/index.d.ts', default: './dist/src/src/index.js' }
	});
	await run(false, member);
	expect(fs.readFileSync(file, 'utf8')).toBe(result);
});

test.each(['svelte-check', 'sv check'])('checks the local mapper for %s', async (check) => {
	const root = tempDir();
	const cwd = path.join(root, 'lib');
	fs.mkdirSync(cwd);
	fs.writeFileSync(
		path.join(root, 'package.json'),
		JSON.stringify({
			workspaces: ['lib'],
			devDependencies: {
				typescript: '^7.1.0',
				'@sveltejs/ts-content-mapper': '^0.2.1',
				'svelte-check': '^4.8.1'
			}
		})
	);
	const pkg = {
		...library,
		devDependencies: { svelte: '^5.60.0' },
		scripts: { check }
	};
	fs.writeFileSync(path.join(cwd, 'package.json'), JSON.stringify(pkg));
	const config = path.join(cwd, 'tsconfig.json');
	fs.writeFileSync(config, '{}');
	const workspace = await createWorkspace({ cwd, packageManager: 'npm' });
	const requires = vi.fn();
	await migration.setup({ ...workspace, pkg, requires });
	expect(requires).toHaveBeenCalledWith('typescript-7');

	requires.mockClear();
	fs.writeFileSync(
		config,
		JSON.stringify({ contentMappers: [{ package: '@sveltejs/ts-content-mapper' }] })
	);
	await migration.setup({ ...workspace, pkg, requires });
	expect(requires).not.toHaveBeenCalled();
});

function setupWithConfig(source: string, file = 'svelte.config.js') {
	const cwd = tempDir();
	fs.writeFileSync(path.join(cwd, file), source);
	return setup({ ...library, devDependencies: { svelte: '^5.0.0' } }, cwd);
}

test.each([
	'preprocess()',
	'preprocess({ scss: true })',
	'preprocess({ typescript: true })',
	'[other(), preprocess({ typescript: {} })]'
])('blocks TypeScript preprocessing with %s', async (expression) => {
	const setup = setupWithConfig(`import preprocess from 'svelte-preprocess';
			const config = { preprocess: ${expression} };
			export default config;`);
	await expect(setup).rejects.toThrow(/svelte\.config\.js.*typescript: false.*vitePreprocess/);
});

test('detects aliased sveltePreprocess in the SvelteKit Vite plugin', async () => {
	const setup = setupWithConfig(
		`import { sveltePreprocess as prep } from 'svelte-preprocess';
		import { sveltekit } from '@sveltejs/kit/vite';
		export default { plugins: [sveltekit({ preprocess: prep() })] };`,
		'vite.config.ts'
	);
	await expect(setup).rejects.toThrow(/vite\.config\.ts.*typescript: false.*prep\(\)/);
});

test('detects sveltePreprocess in the standalone Svelte Vite plugin', async () => {
	const setup = setupWithConfig(
		`import { defineConfig } from 'vite';
		import { sveltePreprocess } from 'svelte-preprocess';
		import { svelte as plugin } from '@sveltejs/vite-plugin-svelte';
		const plugins = [plugin({ preprocess: sveltePreprocess() })];
		export default defineConfig({ plugins });`,
		'vite.config.js'
	);
	await expect(setup).rejects.toThrow(/vite\.config\.js.*typescript: false/);
});

test('detects the standalone TypeScript preprocessor', async () => {
	const setup = setupWithConfig(`import { typescript } from 'svelte-preprocess';
		export default { preprocess: typescript() };`);
	await expect(setup).rejects.toThrow('Remove typescript()');
});

test.each([
	'sveltePreprocess({ typescript: false })',
	'[scss(), vitePreprocess()]',
	'sveltePreprocess(options)',
	'sveltePreprocess({ ...options })',
	'sveltePreprocess({ typescript: enabled })'
])('leaves disabled, unrelated or dynamic preprocessing alone: %s', async (expression) => {
	const setup = setupWithConfig(`import { sveltePreprocess, scss } from 'svelte-preprocess';
			export default { preprocess: ${expression} };`);
	await expect(setup).resolves.toBeUndefined();
});

test('rejects projects without @sveltejs/package', async () => {
	const pkg = { ...library, dependencies: { svelte: '^5.0.0' } };
	await expect(setup(pkg)).rejects.toThrow('@sveltejs/package');
});
