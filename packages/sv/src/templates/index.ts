import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { loadPackageJson, parse, sanitizeName } from '@sveltejs/sv-utils';
import { sort_record, filePaths, type PackageJSON } from '../core/common.ts';
import { prepareSvApi } from '../core/engine.ts';
import {
	defineTemplate,
	type ApplyTemplateOptions,
	type ApplyTemplateResult,
	type Template
} from '../core/templates.ts';
import { createWorkspace } from '../core/workspace.ts';
import addon from './addon.ts';
import demo from './demo.ts';
import library from './library.ts';
import minimal from './minimal.ts';
import playground from './playground.ts';
import { publicTemplateTypes, type File, type LanguageType, type TemplateType } from './types.ts';
import { mkdirp, copy, dist_dir, replace, kv } from './utils.ts';

export type { LanguageType } from './types.ts';
export type { TemplateType };

export const templates: Record<TemplateType | 'playground', Template> = {
	addon,
	demo,
	library,
	minimal,
	playground,
	// 'svelte' comes verbatim from create-vite, `package.json` included
	svelte: defineTemplate({ id: 'svelte', verbatim: true })
};

export function getTemplate(template: TemplateType | 'playground'): Template {
	return templates[template];
}

export type Options = {
	cwd: string;
	name: string;
	template: TemplateType;
	types: LanguageType;
};

export function create({ cwd, ...options }: Options): void {
	mkdirp(cwd);

	const template = templates[options.template];
	write_template_files(template, options.types, options.name, cwd);

	if (template.verbatim) return;

	finalize_package_json(cwd, options.name);
}

export type TemplateMetadata = { name: TemplateType; title: string; description: string };

// The order of templates here determines the order they are displayed inside the CLI
export function getTemplates(): TemplateMetadata[] {
	return publicTemplateTypes.map((name) => ({
		name,
		title: templates[name].title ?? templates[name].id,
		description: templates[name].description ?? ''
	}));
}

export async function applyTemplate({
	template,
	cwd,
	types,
	args = {},
	packageManager
}: ApplyTemplateOptions): Promise<ApplyTemplateResult> {
	if (!template.run) return { filesToFormat: [], installNeeded: false };

	const workspace = await createWorkspace({ cwd, packageManager });
	const { sv, finalize } = prepareSvApi(workspace);

	try {
		await template.run({ ...workspace, types, args, sv });
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		throw new Error(`Template '${template.id}' failed during run: ${msg}`, { cause: err });
	}

	const { installNeeded, modifiedFiles } = await finalize();
	return {
		filesToFormat: Array.from(modifiedFiles),
		installNeeded
	};
}

export function parseTemplateFiles(files: File[], types: LanguageType): File[] {
	const output: File[] = [];
	for (const file of files) {
		const { name, contents } = file;

		// ambient declarations only make sense alongside a type checker;
		// `app.d.ts` is kept for `checkjs` since JSDoc checking relies on it
		if (name.endsWith('.d.ts')) {
			if (types === 'typescript' || (types === 'checkjs' && path.basename(name) === 'app.d.ts')) {
				output.push(file);
			}
			continue;
		}

		// `tsconfig.json` content is valid `jsconfig.json`, only the name differs
		if (name === 'tsconfig.json') {
			const config_name = types === 'typescript' ? name : 'jsconfig.json';
			output.push({ name: config_name, contents });
			continue;
		}

		if (name.endsWith('.ts')) {
			if (types === 'typescript') {
				output.push({ name, contents: strip_jsdoc(contents) });
			} else {
				const js = strip_typescript(contents);
				output.push({
					name: name.replace(/\.ts$/, '.js'),
					contents: types === 'none' ? strip_jsdoc(js) : js
				});
			}
			continue;
		}

		if (name.endsWith('.svelte')) {
			let stripped = contents;
			if (types !== 'typescript') stripped = strip_svelte_scripts(stripped);
			if (types !== 'checkjs') stripped = strip_jsdoc(stripped);
			output.push({ name, contents: stripped });
			continue;
		}

		// catch-all: everything else is language-independent
		output.push(file);
	}

	return output;
}

export function strip_typescript(content: string): string {
	let code = stripTypeScriptTypes(content, { mode: 'strip' });

	// `stripTypeScriptTypes` replace types with whitespace which we remove here
	code = code.replace(/^[ \t]*[a-z]+[ \t]*;[ \t]*$/gm, '');

	// Replace "local import" that ends with ".ts" to ".js"
	code = code.replace(/import (.+?) from (['"])(.+?)\.ts\2/g, 'import $1 from $2$3.js$2');

	return parse.script(code).generateCode();
}

export function strip_jsdoc(content: string): string {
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
 * Derives the per-language `package.json` variant. `checkjs` only rewrites the
 * tsconfig path in the check scripts; `none` drops typechecking entirely.
 */
export function package_variant(pkg: PackageJSON, template: string, types: LanguageType): string {
	if (types === 'checkjs') {
		for (const key of ['check', 'check:watch']) {
			if (typeof pkg.scripts?.[key] === 'string') {
				pkg.scripts[key] = pkg.scripts[key].replaceAll('./tsconfig.json', './jsconfig.json');
			}
		}
	}

	if (types === 'none') {
		delete pkg.scripts?.check;
		delete pkg.scripts?.['check:watch'];
		delete pkg.devDependencies?.['svelte-check'];

		// `typescript` is only a typechecking dependency, except for the
		// library template where packaging (`svelte-package`) needs it
		if (template !== 'library') delete pkg.devDependencies?.typescript;
	}

	return JSON.stringify(pkg, null, '\t') + '\n';
}

/**
 * Strips the TypeScript from every `<script lang="ts">` block. The markup
 * around the scripts is left untouched so the original formatting is
 * preserved (e.g. double line breaks); only the script content is reprinted.
 */
function strip_svelte_scripts(contents: string): string {
	return contents.replace(
		/<script([^>]+)>([\s\S]+?)<\/script>/g,
		(match, attrs: string, script: string) => {
			const js = strip_typescript(script)
				.trim()
				// indent each line so it sits correctly inside <script>
				.replace(/^(.)/gm, '\t$1');

			return `<script${attrs.replace(' lang="ts"', '')}>\n${js}\n</script>`;
		}
	);
}

function write_template_files(template: Template, types: LanguageType, name: string, cwd: string) {
	const dir = path.join(dist_dir, 'templates', template.id);
	copy(`${dir}/assets`, cwd, (name: string) => name.replace('DOT-', '.'), kv(name));

	const { source, data } = loadPackageJson(dir);
	const contents = template.verbatim ? source : package_variant(data, template.id, types);
	fs.writeFileSync(path.join(cwd, 'package.json'), replace(contents, kv(name)));

	// the `svelte` template (create-vite) still ships per-language manifests — its
	// language variants are upstream-authored, not derivable by stripping
	const legacy = `${dir}/files.types=${types}.json`;
	const single = `${dir}/files.json`;
	const manifest = fs.existsSync(single) ? single : legacy;
	const files = JSON.parse(fs.readFileSync(manifest, 'utf-8')) as File[];

	const processed = manifest === single ? parseTemplateFiles(files, types) : files;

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
