import fs from 'node:fs';
import path from 'node:path';
import { js, svelteConfig, transforms } from '@sveltejs/sv-utils';
import { defineMigrationTask } from '../../../index.ts';
import { createMigrationTaskComment, MIGRATION_TASK_MARKER } from '../../../migration-task.ts';

const LIB_ALIAS = /(?<=(['"`]))\$lib(\/(.*?)\1|\1)/g;
const STYLE_TAG = /(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)/gi;

function libSubpathImports(libDir: string): Record<string, string> {
	return { '#lib': `./${libDir}/index.js`, '#lib/*': `./${libDir}/*` };
}

export default defineMigrationTask({
	id: 'lib-alias',
	description: 'Replace the $lib alias with #lib subpath imports',
	run: ({ sv, cwd, file, directory, dependencyVersion }) => {
		const isLibrary = Boolean(dependencyVersion('@sveltejs/package'));

		sv.file(
			'package.json',
			transforms.json(({ data }) => {
				data.imports = { ...libSubpathImports(directory.lib), ...data.imports };
			})
		);

		sv.files(
			{
				include: [
					`**/*.{svelte,svelte.ts,svelte.js,ts,js,svx,md}`,
					`**/.storybook/**/*.{svelte,svelte.ts,svelte.js,ts,js,svx,md}`
				],
				where: (content) => content.includes('$lib')
			},
			(content) => {
				const rewritten = content
					.replace(
						STYLE_TAG,
						(_, open, css: string, close) =>
							`${open}${css.replace(LIB_ALIAS, (match) => match.replace('$lib', '#lib'))}${close}`
					)
					.replace(LIB_ALIAS, (match, _quote, _, import_path) => {
						match = match.replace('$lib', '#lib');
						// Add explicit file extensions
						if (import_path && !import_path.endsWith('.js') && !import_path.endsWith('.ts')) {
							for (const ending of ['.ts', '.js', '/index.ts', '/index.js']) {
								if (fs.existsSync(path.join(cwd, directory.lib, import_path + ending))) {
									// always import as `.js` for library
									const specifier = isLibrary ? ending.replace('.ts', '.js') : ending;
									return match.slice(0, -1) + specifier + match.slice(-1);
								}
							}
						}
						return match;
					});
				return rewritten === content ? false : rewritten;
			}
		);

		// The workspace captured files.lib before this task ran. Remove it only after moving
		// the alias to package imports, whether the config lives in Svelte or Vite.
		if (svelteConfig.find(cwd)) {
			svelteConfig.edit({ sv, cwd }, ({ config, location }) => {
				const kit =
					location.kind === 'svelte'
						? js.object.findProperty(config, { name: 'kit' })?.value
						: config;
				if (kit?.type !== 'ObjectExpression') return false;
				const files = js.object.findProperty(kit, { name: 'files' })?.value;
				if (files?.type !== 'ObjectExpression') return false;
				if (!js.object.removeProperty(files, { name: 'lib' })) return false;
				if (files.properties.length === 0) js.object.removeProperty(kit, { name: 'files' });
			});
		}

		if (file.typeConfig) {
			sv.file(path.relative(cwd, file.typeConfig), (content) => {
				if (
					!content.includes('rewriteRelativeImportExtensions') ||
					content.includes(MIGRATION_TASK_MARKER)
				) {
					return false;
				}

				return (
					createMigrationTaskComment(
						'`rewriteRelativeImportExtensions` causes subpath imports with a `.ts` extension (`#lib/index.ts`) to report a type error (TS2877) and should be removed'
					) +
					'\n' +
					content
				);
			});
		}
	}
});
