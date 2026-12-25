import fs from 'node:fs';
import path from 'node:path';
import * as find from 'empathic/find';
import { format } from 'oxfmt';
import oxfmtConfig from '../../../../../oxfmt.config.ts';
import { package_variants, strip_jsdoc, strip_typescript } from '../index.ts';
import { mkdirp } from '../utils.ts';

/** @import { File, LanguageType } from '../types.ts' */

const pkgRoot = path.resolve(import.meta.dirname, '..', '..', '..');
const workspaceFile = find.up('pnpm-workspace.yaml', { cwd: import.meta.dirname });
if (!workspaceFile) throw new Error('could not locate pnpm-workspace.yaml');
const ROOT = path.dirname(workspaceFile);

/**
 * @param {string} string
 * @param {RegExp} regexp
 * @param {(m: any, attrs: string, typescript: string) => Promise<string>} replacer
 */
async function replace_async(string, regexp, replacer) {
	const replacements = await Promise.all(
		// @ts-ignore
		Array.from(string.matchAll(regexp), (match) => replacer(...match))
	);
	let i = 0;
	return string.replace(regexp, () => replacements[i++]);
}

/**
 * @param {string} dist
 */
export async function generate_kit_template(dist) {
	const templates = fs.readdirSync(pkgRoot);

	for (const template of templates) {
		if (template[0] === '.') continue;

		const dir = path.join(dist, 'templates', template);
		const assets = path.join(dir, 'assets');
		mkdirp(assets);

		const cwd = path.resolve(pkgRoot, template);

		const meta_file = path.join(cwd, '.meta.json');
		if (!fs.existsSync(meta_file)) throw new Error('Template must have a .meta.json file');

		/** @type {Record<LanguageType, File[]>} */
		const types = {
			typescript: [],
			checkjs: [],
			none: []
		};

		const files = fs
			.readdirSync(cwd, { recursive: true, withFileTypes: true })
			.filter((entry) => entry.isFile())
			.map(({ parentPath, name }) => path.join(path.relative(cwd, parentPath), name))
			.sort();
		for (const name of files) {
			if (name === '.meta.json') continue;

			if (name === 'package.json') {
				// `pkgRoot` is `packages/sv/src`; the workspace's `packages/` dir is two levels up
				const getVersion = (/** @type {string} */ pkgDir) => {
					const pkgPath = path.join(ROOT, 'packages', pkgDir, 'package.json');
					return JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version;
				};
				const replaceWorkspace = (
					/** @type {string} */ str,
					/** @type {string} */ key,
					/** @type {string} */ version
				) => {
					return str.replaceAll(`"${key}": "workspace:*"`, `"${key}": "^${version}"`);
				};

				let contents = fs.readFileSync(path.join(cwd, name), 'utf8');
				contents = replaceWorkspace(contents, 'sv', getVersion('sv'));
				contents = replaceWorkspace(contents, '@sveltejs/sv-utils', getVersion('sv-utils'));

				const variants = package_variants(JSON.parse(contents), template);
				fs.writeFileSync(path.join(dir, 'package.json'), contents);
				for (const lang of /** @type {LanguageType[]} */ (['typescript', 'checkjs', 'none'])) {
					types[lang].push({ name, contents: JSON.stringify(variants[lang], null, '\t') + '\n' });
				}
				continue;
			}

			if (name === 'tsconfig.json' || name === 'jsconfig.json') {
				const contents = fs.readFileSync(path.join(cwd, name), 'utf8');

				types.typescript.push({ name: 'tsconfig.json', contents });
				types.checkjs.push({ name: 'jsconfig.json', contents });
				types.none.push({ name: 'jsconfig.json', contents });

				continue;
			}

			const contents = fs.readFileSync(path.join(cwd, name), 'utf8');

			// `.d.ts` must be checked before `.ts`
			if (name.endsWith('.d.ts')) {
				if (name.endsWith('app.d.ts')) types.checkjs.push({ name, contents });
				types.typescript.push({ name, contents });
			} else if (name.endsWith('.ts')) {
				const js = (await format('file.js', strip_typescript(contents), oxfmtConfig)).code;
				const js_name = name.replace(/\.ts$/, '.js');

				types.typescript.push({ name, contents: strip_jsdoc(contents) });
				types.checkjs.push({ name: js_name, contents: js });
				types.none.push({ name: js_name, contents: strip_jsdoc(js) });
			} else if (name.endsWith('.svelte')) {
				// we jump through some hoops, rather than just using svelte.preprocess,
				// so that the output preserves the original formatting to the extent
				// possible (e.g. preserving double line breaks); oxfmt then tidies up
				// the end result
				const js_contents = await replace_async(
					contents,
					/<script([^>]+)>([\s\S]+?)<\/script>/g,
					async (
						/** @type {any} */ m,
						/** @type {string} */ attrs,
						/** @type {string} */ typescript
					) => {
						const stripped = strip_typescript(typescript);
						const { code: formatted } = await format('file.js', stripped, oxfmtConfig);
						const contents = formatted
							.trim()
							// indent each line so it sits correctly inside <script>
							.replace(/^(.)/gm, '\t$1');

						return `<script${attrs.replace(' lang="ts"', '')}>\n${contents}\n</script>`;
					}
				);

				types.typescript.push({ name, contents: strip_jsdoc(contents) });
				types.checkjs.push({ name, contents: js_contents });
				types.none.push({ name, contents: strip_jsdoc(js_contents) });
			} else {
				// catch-all: everything else is saved as-is
				const dest = path.join(assets, name.replace(/^\./, 'DOT-'));
				mkdirp(path.dirname(dest));
				fs.copyFileSync(path.join(cwd, name), dest);
			}
		}

		fs.copyFileSync(meta_file, path.join(dir, 'meta.json'));
		fs.writeFileSync(
			path.join(dir, 'files.types=typescript.json'),
			JSON.stringify(types.typescript, null, '\t')
		);
		fs.writeFileSync(
			path.join(dir, 'files.types=checkjs.json'),
			JSON.stringify(types.checkjs, null, '\t')
		);
		fs.writeFileSync(
			path.join(dir, 'files.types=none.json'),
			JSON.stringify(types.none, null, '\t')
		);
	}
}
