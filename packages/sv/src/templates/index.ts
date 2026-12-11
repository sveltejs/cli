import fs from 'node:fs';
import path from 'node:path';
import { sanitizeName } from '@sveltejs/sv-utils';
import { sort_record, filePaths, type PackageJSON } from '../core/common.ts';
import { defineTemplate, type LanguageType, type Template } from '../core/config.ts';
import { mkdirp, copy, dist_dir, replace, kv } from '../core/dist.ts';
import addon from './addon.ts';
import demo from './demo.ts';
import { processTemplateFiles, type File } from './language.ts';
import library from './library.ts';
import minimal from './minimal.ts';
import playground from './playground.ts';

export type { File, LanguageType };

export type TemplateType = 'minimal' | 'demo' | 'library' | 'addon' | 'svelte';

/**
 * The template registry — the same explicit list pattern as `addons/index.ts`.
 * Every template is defined by its entry here; whether it ships a directory of
 * template files is optional (e.g. `svelte` comes verbatim from create-vite and
 * `library` writes its files via `run`). The build script
 * (`templates/scripts/generate-templates.js`) iterates this record.
 */
export const definitions: Record<TemplateType | 'playground', Template> = {
	minimal,
	demo,
	library,
	addon,
	// 'svelte' comes verbatim from create-vite
	svelte: defineTemplate({ id: 'svelte' }),
	playground
};

export function getTemplate(template: TemplateType | 'playground'): Template {
	return definitions[template];
}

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

	// Files that are not relevant for 'addon' template
	if (options.template === 'addon') {
		for (const name of [
			'svelte.config.js',
			'svelte.config.ts',
			'vite.config.js',
			'vite.config.ts'
		]) {
			fs.rmSync(path.join(cwd, name), { force: true });
		}
	}
}

export type TemplateMetadata = { name: TemplateType; title: string; description: string };

// The order of templates here determines the order they are displayed inside the CLI
export const templates: TemplateMetadata[] = (['minimal', 'demo', 'library', 'addon'] as const).map(
	(name) => ({
		name,
		title: definitions[name].title!,
		description: definitions[name].description!
	})
);

function write_template_files(template: string, types: LanguageType, name: string, cwd: string) {
	const dir = path.join(dist_dir, 'templates', template);
	copy(`${dir}/assets`, cwd, (name: string) => name.replace('DOT-', '.'), kv(name));
	copy(`${dir}/package.json`, `${cwd}/package.json`, undefined, kv(name));

	// the `svelte` template (create-vite) still ships per-language manifests — its
	// language variants are upstream-authored, not derivable by stripping
	const legacy = `${dir}/files.types=${types}.json`;
	const single = `${dir}/files.json`;
	const manifest = fs.existsSync(single) ? single : legacy;
	const files = JSON.parse(fs.readFileSync(manifest, 'utf-8')) as File[];

	const processed = manifest === single ? processTemplateFiles(files, types) : files;

	processed.forEach((file) => {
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
