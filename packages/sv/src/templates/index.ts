import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { sanitizeName } from '@sveltejs/sv-utils';
import { sort_record, filePaths, type PackageJSON } from '../core/common.ts';
import { publicTemplateTypes, type File, type LanguageType, type TemplateType } from './types.ts';
import { mkdirp, copy, dist_dir, replace, kv } from './utils.ts';

export type Options = {
	cwd: string;
	name: string;
	template: TemplateType;
	types: LanguageType;
};

export function create({ cwd, ...options }: Options): void {
	mkdirp(cwd);

	write_template_files(options.template, options.types, options.name, cwd);

	// 'svelte' comes verbatim from create-vite
	if (options.template !== 'svelte') {
		finalize_package_json(cwd, options.name);
	}
}

export type TemplateMetadata = { name: TemplateType; title: string; description: string };

/**
 * Reads each template's title/description from the manifests built by
 * `scripts/generate-kit-template.js`. Lazy because the build script itself
 * imports this module before those manifests exist.
 */
export function getTemplates(): TemplateMetadata[] {
	return publicTemplateTypes.map((dir) => {
		const meta_file = path.join(dist_dir, 'templates', dir, 'meta.json');
		const { title, description } = JSON.parse(fs.readFileSync(meta_file, 'utf8'));

		return {
			name: dir,
			title,
			description
		};
	});
}

export function strip_typescript(content: string) {
	let code = stripTypeScriptTypes(content, { mode: 'strip' });

	// `stripTypeScriptTypes` replace types with whitespace which we remove here
	code = code.replace(/^[ \t]*[a-z]+[ \t]*;[ \t]*$/gm, '');

	// Replace "local import" that ends with ".ts" to ".js"
	code = code.replace(/import (.+?) from (['"])(.+?)\.ts\2/g, 'import $1 from $2$3.js$2');
	return code;
}

export function strip_jsdoc(content: string) {
	return content
		.replace(/ \/\*\*\*\//g, '')
		.replace(
			/\/\*\*([\s\S]+?)(@[\s\S]+?)?\*\/([\s\n]+)/g,
			(match, description, tags, whitespace) => {
				if (/^\s+(\*\s*)?$/.test(description)) {
					return '';
				}

				return `/**${description.replace(/\* $/, '')}*/${whitespace}`;
			}
		);
}

/**
 * Derive the per-language `package.json` variants from the template's
 * TypeScript-complete `package.json`. `checkjs` only rewrites the tsconfig
 * path in the check scripts; `none` drops typechecking entirely.
 */
export function package_variants(
	pkg: PackageJSON,
	template: string
): Record<LanguageType, PackageJSON> {
	const typescript = pkg;
	const checkjs = structuredClone(pkg);
	const none = structuredClone(pkg);

	for (const key of ['check', 'check:watch']) {
		if (typeof checkjs.scripts?.[key] === 'string') {
			checkjs.scripts[key] = checkjs.scripts[key].replaceAll('./tsconfig.json', './jsconfig.json');
		}
	}

	if (none.scripts) {
		delete none.scripts.check;
		delete none.scripts['check:watch'];
	}

	if (none.devDependencies) {
		delete none.devDependencies['svelte-check'];

		// `typescript` is only a typechecking dependency, except for the
		// library template where packaging (`svelte-package`) needs it
		if (template !== 'library') delete none.devDependencies.typescript;
	}

	return { typescript, checkjs, none };
}

function write_template_files(template: string, types: LanguageType, name: string, cwd: string) {
	const dir = path.join(dist_dir, 'templates', template);
	copy(`${dir}/assets`, cwd, (name: string) => name.replace('DOT-', '.'), kv(name));
	copy(`${dir}/package.json`, `${cwd}/package.json`, undefined, kv(name));

	const manifest = `${dir}/files.types=${types}.json`;
	const files = JSON.parse(fs.readFileSync(manifest, 'utf-8')) as File[];

	files.forEach((file) => {
		const dest = path.join(cwd, file.name);
		mkdirp(path.dirname(dest));
		fs.writeFileSync(dest, replace(file.contents, kv(name)));
	});
}

function finalize_package_json(cwd: string, name: string) {
	const pkg_file = path.join(cwd, filePaths.packageJson);
	const pkg: PackageJSON = JSON.parse(fs.readFileSync(pkg_file, 'utf-8'));

	if (pkg.dependencies) pkg.dependencies = sort_record(pkg.dependencies);
	if (pkg.devDependencies) pkg.devDependencies = sort_record(pkg.devDependencies);
	pkg.name = sanitizeName(name, 'package');

	fs.writeFileSync(pkg_file, JSON.stringify(pkg, null, '\t') + '\n');
}
