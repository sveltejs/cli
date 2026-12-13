import fs from 'node:fs';
import path from 'node:path';
import { mkdirp } from '../../core/dist.ts';
import { definitions } from '../index.ts';

/** @import { File } from '../../core/scaffold.ts' */

const pkgRoot = path.resolve(import.meta.dirname, '..', '..');

/**
 * Bundles every template's TypeScript-complete sources into a single
 * `files.json` manifest. The language variant a project is created with is
 * derived from these sources at creation time (`core/scaffold.ts`), so no
 * stripping or formatting happens here. Binary assets are copied verbatim.
 * @param {string} dist
 */
export function generate_kit_template(dist) {
	const templatesRoot = path.resolve(import.meta.dirname, '..');

	const orphan_dirs = fs
		.readdirSync(templatesRoot, { withFileTypes: true })
		.filter(
			(entry) =>
				entry.isDirectory() &&
				!entry.name.startsWith('.') &&
				!['scripts', 'tests'].includes(entry.name) &&
				!(entry.name in definitions)
		)
		.map((entry) => entry.name);
	if (orphan_dirs.length > 0) {
		throw new Error(`Template directories without a definition: ${orphan_dirs.join(', ')}`);
	}

	for (const definition of Object.values(definitions)) {
		const template = definition.id;
		const cwd = path.resolve(templatesRoot, template);

		// a definition with neither a directory nor an `extends` contributes no
		// files at all: `svelte` comes verbatim from create-vite. Definitions that
		// only extend (e.g. `library` writes its own files via `run`) still bundle
		// the extended template's files under their own id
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
				const packagesDir = path.resolve(pkgRoot, '..', '..', '..');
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

				// also kept as a plain file: the workspace override reads it to
				// know the template's dependencies before the project exists
				fs.writeFileSync(path.join(dir, 'package.json'), contents);
				manifest.push({ name, contents });
				continue;
			}

			// code files are language-derived at creation time (`core/scaffold.ts`)
			if (name === 'tsconfig.json' || /\.(ts|svelte)$/.test(name)) {
				manifest.push({ name, contents: fs.readFileSync(src, 'utf8') });
				continue;
			}

			// everything else (dotfiles, images, ...) is shipped as an asset
			const dest = path.join(assets, name.replace(/^\./, 'DOT-'));
			mkdirp(path.dirname(dest));
			fs.copyFileSync(src, dest);
		}

		fs.writeFileSync(path.join(dir, 'files.json'), JSON.stringify(manifest, null, '\t'));
	}
}
