import fs from 'node:fs';
import path from 'node:path';
import { templates } from '../index.ts';
import { mkdirp } from '../utils.ts';

/** @import { File } from '../types.ts' */

/**
 * Bundles every template's TypeScript-complete sources into a single
 * `files.json` manifest. The language variant a project is created with is
 * derived from these sources at creation time (`templates/index.ts`), so no
 * stripping or formatting happens here. Binary assets are copied verbatim.
 * @param {string} dist
 */
export function generate_kit_template(dist) {
	const templatesRoot = path.resolve(import.meta.dirname, '..');

	for (const definition of Object.values(templates)) {
		const template = definition.id;
		const cwd = path.resolve(templatesRoot, template);

		if (!fs.existsSync(cwd) && !definition.extends) continue;

		const dir = path.join(dist, 'templates', template);
		const assets = path.join(dir, 'assets');
		mkdirp(assets);

		const meta_file = path.join(cwd, '.meta.json');
		if (!fs.existsSync(meta_file)) throw new Error('Template must have a .meta.json file');

		const template_paths = [cwd];
		if (definition.extends) {
			const base_template_path = path.resolve(templatesRoot, definition.extends);
			if (!fs.existsSync(base_template_path)) {
				throw new Error(`Template '${template}' extends missing template '${definition.extends}'`);
			}
			template_paths.unshift(base_template_path);
		}
		/** @type {Map<string, string>} */
		const filesMap = new Map();
		for (const template_path of template_paths) {
			if (!fs.existsSync(template_path)) continue;
			for (const entry of fs.readdirSync(template_path, { recursive: true, withFileTypes: true })) {
				if (!entry.isFile()) continue;
				const name = path
					.relative(template_path, path.join(entry.parentPath, entry.name))
					.replaceAll(path.sep, '/');
				if (name === '.meta.json') continue;
				filesMap.set(name, path.join(template_path, name));
			}
		}
		const files = Array.from(filesMap)
			// normalize file order
			.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

		/** @type {File[]} */
		const manifest = [];
		for (const [name, src] of files) {
			if (name === 'package.json') {
				const packagesDir = path.resolve(templatesRoot, '..', '..', '..');
				const getVersion = (/** @type {string} */ pkgDir) => {
					const pkgPath = path.join(packagesDir, pkgDir, 'package.json');
					return JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version;
				};
				const replaceWorkspace = (
					/** @type {string} */ str,
					/** @type {string} */ key,
					/** @type {string} */ version
				) => {
					return str.replaceAll(`"${key}": "workspace:*"`, `"${key}": "^${version}"`);
				};

				let contents = fs.readFileSync(src, 'utf8');
				contents = replaceWorkspace(contents, 'sv', getVersion('sv'));
				contents = replaceWorkspace(contents, '@sveltejs/sv-utils', getVersion('sv-utils'));

				fs.writeFileSync(path.join(dir, 'package.json'), contents);
				continue;
			}

			// code files are language-derived at creation time (`templates/index.ts`)
			if (name === 'tsconfig.json' || /\.(ts|svelte)$/.test(name)) {
				manifest.push({ name, contents: fs.readFileSync(src, 'utf8') });
				continue;
			}

			// everything else (dotfiles, images, ...) is shipped as an asset
			const dest = path.join(assets, name.replace(/^\./, 'DOT-'));
			mkdirp(path.dirname(dest));
			fs.copyFileSync(src, dest);
		}

		fs.copyFileSync(meta_file, path.join(dir, 'meta.json'));
		fs.writeFileSync(path.join(dir, 'files.json'), JSON.stringify(manifest, null, '\t'));
	}
}
