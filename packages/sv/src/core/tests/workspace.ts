import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { createWorkspace } from '../workspace.ts';

const configs = [
	['svelte.config.js', `export default { kit: { files: { src: 'source' } } };`],
	[
		'vite.config.ts',
		`import { sveltekit } from '@sveltejs/kit/vite';
const config = { plugins: [sveltekit({ files: { src: 'source' } })] };
export default config;`
	]
];

function withWorkspace(files: Record<string, string>, fn: (cwd: string) => Promise<void>) {
	return async () => {
		const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-workspace-'));
		try {
			fs.writeFileSync(
				path.join(cwd, 'package.json'),
				JSON.stringify({ private: true, devDependencies: { '@sveltejs/kit': '^3.5.0' } })
			);
			for (const [file, content] of Object.entries(files)) {
				fs.writeFileSync(path.join(cwd, file), content);
			}
			await fn(cwd);
		} finally {
			fs.rmSync(cwd, { recursive: true, force: true });
		}
	};
}

describe('createWorkspace directories', () => {
	test.each(configs)('reads files.src from %s', async (file, content) => {
		await withWorkspace({ [file]: content }, async (cwd) => {
			const workspace = await createWorkspace({ cwd, packageManager: 'pnpm' });
			expect(workspace.directory).toEqual({
				src: 'source',
				lib: 'source/lib',
				kitRoutes: 'source/routes'
			});
			expect(fs.readFileSync(path.join(cwd, file), 'utf8')).toBe(content);
		})();
	});

	test(
		'preserves explicit lib and routes alongside a custom source directory',
		withWorkspace(
			{
				'vite.config.js': `import { sveltekit } from '@sveltejs/kit/vite';
export default { plugins: [sveltekit({ files: { src: 'source', lib: 'shared', routes: 'source/pages' } })] };`
			},
			async (cwd) => {
				const workspace = await createWorkspace({ cwd, packageManager: 'pnpm' });
				expect(workspace.directory).toEqual({
					src: 'source',
					lib: 'shared',
					kitRoutes: 'source/pages'
				});
			}
		)
	);

	test.each(['', '.', './'])('uses the project root for files.src %j', async (src) => {
		await withWorkspace(
			{ 'svelte.config.js': `export default { kit: { files: { src: '${src}' } } };` },
			async (cwd) => {
				const workspace = await createWorkspace({ cwd, packageManager: 'pnpm' });
				expect(workspace.directory).toEqual({ src, lib: 'lib', kitRoutes: 'routes' });
			}
		)();
	});

	test.each(['{ src: getSource() }', '{ src: 42 }', 'getFiles()'])(
		'falls back for unsupported files expressions without evaluating %s',
		async (files) => {
			await withWorkspace(
				{
					'vite.config.js': `import { sveltekit } from '@sveltejs/kit/vite';
export default { plugins: [sveltekit({ files: ${files} })] };`
				},
				async (cwd) => {
					const workspace = await createWorkspace({ cwd, packageManager: 'pnpm' });
					expect(workspace.directory).toEqual({
						src: 'src',
						lib: 'src/lib',
						kitRoutes: 'src/routes'
					});
				}
			)();
		}
	);

	test(
		'keeps the default directories when no config is found',
		withWorkspace({}, async (cwd) => {
			const workspace = await createWorkspace({ cwd, packageManager: 'pnpm' });
			expect(workspace.directory).toEqual({
				src: 'src',
				lib: 'src/lib',
				kitRoutes: 'src/routes'
			});
		})
	);
});
