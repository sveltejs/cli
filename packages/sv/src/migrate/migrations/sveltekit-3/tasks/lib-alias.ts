import fs from 'node:fs';
import path from 'node:path';
import { transforms } from '@sveltejs/sv-utils';
import { defineMigrationTask } from '../../../index.ts';
import { createMigrationTaskComment, MIGRATION_TASK_MARKER } from '../../../migration-task.ts';

// `\1` ends the match at the quote that opened it, so each `$lib` path on a line is its own match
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
