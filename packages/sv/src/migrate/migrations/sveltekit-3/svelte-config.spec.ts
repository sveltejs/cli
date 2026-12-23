import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parse } from '@sveltejs/sv-utils';
import { describe, expect, test } from 'vitest';
import type { SvApi } from '../../../core/config.ts';
import svelteConfigTask from './tasks/svelte-config.ts';

async function migrateConfigs(svelte: string | null, vite: string, extension = 'ts') {
	const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-svelte-config-'));
	const sveltePath = path.join(cwd, 'svelte.config.ts');
	const vitePath = path.join(cwd, `vite.config.${extension}`);
	if (svelte !== null) fs.writeFileSync(sveltePath, svelte);
	fs.writeFileSync(vitePath, vite);

	const sv = {
		file(file: string, edit: (content: string) => string | false) {
			const filePath = path.join(cwd, file);
			const original = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '';
			const edited = edit(original);
			if (edited !== false) fs.writeFileSync(filePath, edited);
		},
		removeFile(file: string) {
			fs.rmSync(path.join(cwd, file));
		},
		files() {},
		devDependency() {}
	} as unknown as SvApi;

	try {
		let error: unknown;
		try {
			await svelteConfigTask.run({ cwd, sv } as never);
		} catch (err) {
			error = err;
		}
		return {
			error,
			svelteConfigExists: fs.existsSync(sveltePath),
			viteConfig: fs.readFileSync(vitePath, 'utf8'),
			packageExists: fs.existsSync(path.join(cwd, 'package.json'))
		};
	} finally {
		fs.rmSync(cwd, { recursive: true, force: true });
	}
}

describe('svelte-config: merge configs', () => {
	test('renames a moved top-level binding that already exists in the vite config', async () => {
		const result = await migrateConfigs(
			`const docs = { base: '/docs' };

const config = { kit: { paths: docs } };

export default config;
`,
			`import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

const docs = () => ({ name: 'docs' });

export default defineConfig({
	plugins: [docs(), sveltekit()]
});
`
		);

		expect(result.error).toBeUndefined();
		expect(() => parse.script(result.viteConfig)).not.toThrow();
		expect(result.viteConfig).toContain("const docs2 = { base: '/docs' }");
		expect(result.viteConfig).toContain('plugins: [docs(), sveltekit({ paths: docs2 })]');
		expect(result.svelteConfigExists).toBe(false);
	});

	test('transfers files.lib to Vite without creating package imports', async () => {
		const result = await migrateConfigs(
			"export default { kit: { files: { lib: 'src/custom', assets: 'static' } } };",
			`import { sveltekit } from '@sveltejs/kit/vite';
export default { plugins: [sveltekit()] };`
		);

		expect(result.error).toBeUndefined();
		expect(result.svelteConfigExists).toBe(false);
		expect(result.viteConfig).toContain("files: { lib: 'src/custom', assets: 'static' }");
		expect(result.packageExists).toBe(false);
	});
});

describe('svelte-config: spreads', () => {
	const vite = `import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({ plugins: [sveltekit()] });
`;

	test.each([
		{
			location: 'the config',
			svelte: `const base = { compilerOptions: { runes: true } };

export default { ...base, kit: {} };
`
		},
		{
			location: '`kit`',
			svelte: `const shared = { alias: { $x: 'src/x' } };

export default { kit: { ...shared } };
`
		}
	])('stops without changing files for a spread in $location', async ({ svelte }) => {
		const result = await migrateConfigs(svelte, vite);

		expect(String(result.error)).toContain(
			"Cannot migrate 'svelte.config.ts': spread syntax (`...`) is not supported during migration."
		);
		expect(result.svelteConfigExists).toBe(true);
		expect(result.viteConfig).toBe(vite);
	});
});

describe('svelte-config: existing Vite config', () => {
	test.each(['js', 'ts'])(
		'leaves files.lib in vite.config.%s for the lib-alias task',
		async (extension) => {
			const content = `import { sveltekit } from '@sveltejs/kit/vite';
export default { plugins: [sveltekit({ files: { lib: 'src/custom' } })] };`;
			const result = await migrateConfigs(null, content, extension);
			expect(result.error).toBeUndefined();
			expect(result.viteConfig).toBe(content);
		}
	);

	test('preserves a computed Vite config when editing an existing plugin', async () => {
		const result = await migrateConfigs(
			null,
			`import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, mergeConfig } from 'vite';
import base from './base';

const plugin = sveltekit({ experimental: { explicitEnvironmentVariables: true } });
export default defineConfig(() => mergeConfig(base, { plugins: [plugin] }));`
		);
		expect(result.error).toBeUndefined();
		expect(result.viteConfig).not.toContain('explicitEnvironmentVariables');
		expect(result.viteConfig).toContain('mergeConfig(base, { plugins: [plugin] })');
	});

	test('updates only the SvelteKit experimental options in place', async () => {
		const result = await migrateConfigs(
			null,
			`import { sveltekit as kit } from '@sveltejs/kit/vite';
export default {
	experimental: { unrelated: true },
	plugins: [kit({
		compilerOptions: { experimental: { async: true } },
		experimental: {
			explicitEnvironmentVariables: true,
			instrumentation: { server: true },
			handleRenderingErrors: true,
			tracing: { server: true },
			forkPreloads: true
		}
	})]
};`
		);
		expect(result.error).toBeUndefined();
		expect(result.viteConfig).toContain('experimental: { unrelated: true }');
		expect(result.viteConfig).toContain('experimental: { async: true }');
		expect(result.viteConfig).toContain('experimental: { forkPreloads: true }');
		expect(result.viteConfig).toContain('tracing: { server: true }');
	});
});
