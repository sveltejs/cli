import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { prepareSvApi } from '../../../core/engine.ts';
import { createWorkspace } from '../../../core/workspace.ts';
import libAliasTask from './tasks/lib-alias.ts';
import svelteConfigTask from './tasks/svelte-config.ts';

const testDirectories: string[] = [];

afterEach(() => {
	for (const directory of testDirectories.splice(0)) {
		fs.rmSync(directory, { recursive: true, force: true });
	}
});

async function migrateLibAlias(
	files: Record<string, string>,
	imports?: Record<string, unknown>,
	initialTask = libAliasTask
) {
	const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-lib-alias-'));
	testDirectories.push(cwd);
	fs.writeFileSync(
		path.join(cwd, 'package.json'),
		JSON.stringify({
			name: 'lib-alias-test',
			private: true,
			type: 'module',
			devDependencies: { '@sveltejs/kit': '^2.0.0' },
			...(imports ? { imports } : {})
		})
	);
	for (const [file, content] of Object.entries(files)) {
		const filePath = path.join(cwd, file);
		fs.mkdirSync(path.dirname(filePath), { recursive: true });
		fs.writeFileSync(filePath, content);
	}

	async function run(task = libAliasTask) {
		const workspace = await createWorkspace({ cwd, packageManager: 'pnpm' });
		const { sv, finalize } = prepareSvApi(workspace);
		await task.run({ ...workspace, sv });
		return finalize();
	}

	const result = await run(initialTask);
	return {
		...result,
		cwd,
		read: (file: string) => fs.readFileSync(path.join(cwd, file), 'utf8'),
		run
	};
}

describe('lib-alias: files.lib', () => {
	test.each(['js', 'ts'])('migrates a custom library directly from vite.config.%s', async (ext) => {
		const result = await migrateLibAlias({
			[`vite.config.${ext}`]: `
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [sveltekit({ files: { lib: 'src/foo' } })]
});
`,
			[`src/foo/message.${ext}`]: "export const message = 'hello';\n",
			[`src/routes/+page.${ext}`]: "import { message } from '$lib/message';\n"
		});

		expect(JSON.parse(result.read('package.json')).imports).toEqual({
			'#lib': './src/foo/index.js',
			'#lib/*': './src/foo/*'
		});
		expect(result.read(`src/routes/+page.${ext}`)).toBe(
			`import { message } from '#lib/message.${ext}';\n`
		);
		expect(result.read(`src/foo/message.${ext}`)).toBe("export const message = 'hello';\n");
		expect(result.read(`vite.config.${ext}`)).not.toContain('files');
		expect(result.read(`vite.config.${ext}`)).toContain('sveltekit({})');
	});

	test('keeps sibling files options and other plugin options', async () => {
		const result = await migrateLibAlias({
			'vite.config.js': `
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [sveltekit({ files: { lib: 'src/foo', assets: 'static' }, paths: { base: '/docs' } })]
});
`
		});

		expect(result.read('vite.config.js')).toMatch(/files:\s*{\s*assets:\s*'static'\s*}/);
		expect(result.read('vite.config.js')).toContain("paths: { base: '/docs' }");
		expect(result.read('vite.config.js')).not.toMatch(/\blib:/);
		expect(JSON.parse(result.read('package.json')).imports['#lib/*']).toBe('./src/foo/*');
	});

	test('handles an aliased import and edits the exported plugin instead of a stray call', async () => {
		const result = await migrateLibAlias({
			'vite.config.js': `
import { sveltekit as kit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

const unused = kit({ files: { lib: 'unused' } });

export default defineConfig({
	plugins: [enabled && kit({ files: { lib: 'src/foo', assets: 'static' } })]
});
`
		});

		expect(result.read('vite.config.js')).toContain(
			"const unused = kit({ files: { lib: 'unused' } })"
		);
		expect(result.read('vite.config.js')).toMatch(
			/plugins:\s*\[enabled && kit\(\{ files: \{ assets: 'static' \} \}\)\]/
		);
		expect(result.read('vite.config.js').match(/\blib:/g)).toHaveLength(1);
		expect(JSON.parse(result.read('package.json')).imports['#lib/*']).toBe('./src/foo/*');
	});

	test.each([
		{ name: 'quoted', files: "'files'", lib: "'lib'" },
		{ name: 'statically computed', files: "['files']", lib: "['lib']" }
	])('removes $name property keys', async ({ files, lib }) => {
		const result = await migrateLibAlias({
			'vite.config.js': `
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [sveltekit({ ${files}: { ${lib}: 'src/foo', assets: 'static' } })]
});
`
		});

		expect(result.read('vite.config.js')).not.toContain(lib);
		expect(result.read('vite.config.js')).toContain(`${files}: { assets: 'static' }`);
		expect(JSON.parse(result.read('package.json')).imports['#lib/*']).toBe('./src/foo/*');
	});

	test.each([
		{ name: 'files', options: "[files]: { lib: 'src/foo' }" },
		{ name: 'lib', options: "files: { [lib]: 'src/foo' }" }
	])('does not treat a dynamic $name key as files.lib', async ({ options }) => {
		const content = `
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

const files = 'files';
const lib = 'lib';

export default defineConfig({
	plugins: [sveltekit({ ${options} })]
});
`;
		const result = await migrateLibAlias({ 'vite.config.js': content });

		expect(result.read('vite.config.js')).toBe(content);
		expect(JSON.parse(result.read('package.json')).imports).toEqual({
			'#lib': './src/lib/index.js',
			'#lib/*': './src/lib/*'
		});
	});

	test('ignores lib options outside the sveltekit call', async () => {
		const content = `
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	test: { files: { lib: 'src/foo' } },
	plugins: [sveltekit({ adapter: 'x' })]
});
`;
		const result = await migrateLibAlias({ 'vite.config.js': content });

		expect(result.read('vite.config.js')).toBe(content);
		expect(JSON.parse(result.read('package.json')).imports['#lib/*']).toBe('./src/lib/*');
	});

	test.each(['js', 'ts'])('edits a standalone svelte.config.%s without moving it', async (ext) => {
		const viteConfig = `import { sveltekit } from '@sveltejs/kit/vite';
export default { plugins: [sveltekit()] };
`;
		const result = await migrateLibAlias({
			[`svelte.config.${ext}`]: `export default {
	compilerOptions: { dev: true },
	kit: { files: { lib: 'src/foo', assets: 'static' }, paths: { base: '/docs' } }
};
`,
			[`vite.config.${ext}`]: viteConfig,
			'src/foo/message.ts': "export const message = 'hello';\n",
			'src/routes/+page.ts': "import { message } from '$lib/message';\n"
		});

		expect(result.read(`svelte.config.${ext}`)).toMatch(/files:\s*{\s*assets:\s*'static'\s*}/);
		expect(result.read(`svelte.config.${ext}`)).toContain('compilerOptions: { dev: true }');
		expect(result.read(`svelte.config.${ext}`)).toContain("paths: { base: '/docs' }");
		expect(result.read(`svelte.config.${ext}`)).not.toMatch(/\blib:/);
		expect(result.read(`vite.config.${ext}`)).toBe(viteConfig);
		expect(JSON.parse(result.read('package.json')).imports['#lib/*']).toBe('./src/foo/*');
		expect(result.read('src/routes/+page.ts')).toBe("import { message } from '#lib/message.ts';\n");
	});

	test('removes an empty files wrapper from a standalone config without a Vite config', async () => {
		const result = await migrateLibAlias({
			'svelte.config.js': "export default { kit: { files: { lib: 'src/foo' } } };\n"
		});

		expect(result.read('svelte.config.js')).not.toContain('files');
		expect(result.read('svelte.config.js')).toContain('kit: {}');
		expect(fs.existsSync(path.join(result.cwd, 'vite.config.js'))).toBe(false);
		expect(JSON.parse(result.read('package.json')).imports['#lib/*']).toBe('./src/foo/*');
	});

	test.each(['js', 'ts'])(
		'keeps the custom library across the config prerequisite for svelte.config.%s',
		async (ext) => {
			const result = await migrateLibAlias(
				{
					[`svelte.config.${ext}`]: "export default { kit: { files: { lib: 'src/foo' } } };\n",
					[`vite.config.${ext}`]: `import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({ plugins: [sveltekit()] });
`,
					[`src/foo/message.${ext}`]: "export const message = 'hello';\n",
					[`src/routes/+page.${ext}`]: "import { message } from '$lib/message';\n"
				},
				undefined,
				svelteConfigTask
			);

			expect(fs.existsSync(path.join(result.cwd, `svelte.config.${ext}`))).toBe(false);
			expect(result.read(`vite.config.${ext}`)).toContain("files: { lib: 'src/foo' }");
			expect(JSON.parse(result.read('package.json')).imports).toBeUndefined();
			expect(result.read(`src/routes/+page.${ext}`)).toContain("from '$lib/message'");

			await result.run();

			expect(JSON.parse(result.read('package.json')).imports).toEqual({
				'#lib': './src/foo/index.js',
				'#lib/*': './src/foo/*'
			});
			expect(result.read(`src/routes/+page.${ext}`)).toBe(
				`import { message } from '#lib/message.${ext}';\n`
			);
			expect(result.read(`vite.config.${ext}`)).not.toContain('files');
			expect(result.read(`vite.config.${ext}`)).toContain('sveltekit({})');
		}
	);

	test('preserves user imports while resolving extensions from the configured library', async () => {
		const imports = {
			'#lib': './custom-entry.js',
			'#lib/*': './custom-library/*',
			'#app/*': './src/app/*'
		};
		const result = await migrateLibAlias(
			{
				'vite.config.js': `import { sveltekit } from '@sveltejs/kit/vite';
export default { plugins: [sveltekit({ files: { lib: 'src/foo' } })] };
`,
				'src/foo/message.ts': "export const message = 'hello';\n",
				'src/routes/+page.ts': "import { message } from '$lib/message';\n"
			},
			imports
		);

		expect(JSON.parse(result.read('package.json')).imports).toEqual(imports);
		expect(result.read('src/routes/+page.ts')).toBe("import { message } from '#lib/message.ts';\n");
		expect(result.read('vite.config.js')).not.toContain('files');
	});

	test('does not create a config when none exists', async () => {
		const result = await migrateLibAlias({
			'src/lib/message.js': "export const message = 'hello';\n",
			'src/routes/+page.js': "import { message } from '$lib/message';\n"
		});

		for (const config of [
			'svelte.config.js',
			'svelte.config.ts',
			'vite.config.js',
			'vite.config.ts'
		]) {
			expect(fs.existsSync(path.join(result.cwd, config))).toBe(false);
		}
		expect(JSON.parse(result.read('package.json')).imports).toEqual({
			'#lib': './src/lib/index.js',
			'#lib/*': './src/lib/*'
		});
		expect(result.read('src/routes/+page.js')).toBe("import { message } from '#lib/message.js';\n");
	});

	test('is idempotent when a fresh workspace no longer has files.lib', async () => {
		const result = await migrateLibAlias({
			'vite.config.js': `import { sveltekit } from '@sveltejs/kit/vite';
export default { plugins: [sveltekit({ files: { lib: 'src/foo' } })] };
`,
			'src/foo/message.ts': "export const message = 'hello';\n",
			'src/routes/+page.ts': "import { message } from '$lib/message';\n"
		});
		const files = ['package.json', 'vite.config.js', 'src/foo/message.ts', 'src/routes/+page.ts'];
		const firstRun = files.map(result.read);

		await result.run();

		expect(files.map(result.read)).toEqual(firstRun);
		expect(JSON.parse(result.read('package.json')).imports['#lib/*']).toBe('./src/foo/*');
	});
});
