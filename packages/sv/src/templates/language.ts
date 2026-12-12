import { stripTypeScriptTypes } from 'node:module';
import { parse } from '@sveltejs/sv-utils';
import type { LanguageType } from '../core/config.ts';

/** A template file as bundled in the template's `files.json` manifest. */
export type File = {
	name: string;
	contents: string;
};

/**
 * Template manifests are TypeScript-complete. Projects, however, are created
 * with one of three type-checking setups, so the files a template ships are
 * derived from that single source at creation time:
 *
 * - `typescript`: sources are written as-is (JSDoc tags stripped)
 * - `checkjs`: sources are stripped to JavaScript, JSDoc is kept for checking
 * - `none`: sources are stripped to JavaScript, type-checking artifacts removed
 *
 * The oxfmt formatting this used to happen at build time is replaced by an
 * esrap reprint of the stripped code, which removes the whitespace left behind
 * by the type erasure while preserving the source's blank lines.
 */
export function processTemplateFiles(files: File[], types: LanguageType): File[] {
	const processed: File[] = [];

	for (const file of files) {
		const { name, contents } = file;

		// ambient declarations only make sense alongside a type checker; `app.d.ts`
		// is kept for `checkjs` since JSDoc checking relies on it
		if (name.endsWith('.d.ts')) {
			if (types === 'typescript') processed.push(file);
			else if (types === 'checkjs' && name.endsWith('app.d.ts')) processed.push(file);
			continue;
		}

		if (name === 'package.json') {
			processed.push({ name, contents: package_variant(contents, types) });
			continue;
		}

		// `tsconfig.json` content is valid `jsconfig.json`, only the name differs
		if (name === 'tsconfig.json') {
			processed.push({ name: types === 'typescript' ? name : 'jsconfig.json', contents });
			continue;
		}

		if (name.endsWith('.ts')) {
			if (types === 'typescript') {
				processed.push({ name, contents: strip_jsdoc(contents) });
			} else {
				const js = to_javascript(contents);
				// `none` has no type checker, so JSDoc tags referencing types go too
				processed.push({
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
			processed.push({ name, contents: stripped });
			continue;
		}

		// catch-all: everything else is language-independent
		processed.push(file);
	}

	return processed;
}

/**
 * Derives the per-language `package.json` variant. `checkjs` only rewrites the
 * tsconfig path in the check scripts; `none` drops typechecking entirely.
 * (The `library` template re-declares `typescript` itself, so packaging
 * (`svelte-package`) keeps working without a type checker.)
 */
function package_variant(contents: string, types: LanguageType): string {
	const pkg = JSON.parse(contents);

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
		delete pkg.devDependencies?.typescript;
	}

	return JSON.stringify(pkg, null, '\t') + '\n';
}

/** Strips TypeScript from `contents` and reprints the result as formatted JavaScript. */
function to_javascript(contents: string): string {
	return parse.script(strip_typescript(contents)).generateCode();
}

function strip_typescript(content: string): string {
	// `stripTypeScriptTypes` replaces types with whitespace which we clean up
	// here; the reprint in `to_javascript` normalizes whatever remains
	// (the API emits an `ExperimentalWarning` on every call — suppressed so it
	// doesn't leak into the user's terminal during `sv create`)
	const emitWarning = process.emitWarning;
	process.emitWarning = () => {};
	try {
		let code = stripTypeScriptTypes(content, { mode: 'strip' });
		code = code.replace(/^[ \t]*[a-z]+[ \t]*;[ \t]*$/gm, '');

		// local imports keep their `.ts` extension, preserving the quote character
		code = code.replace(/import (.+?) from (['"])(.+?)\.ts\2/g, 'import $1 from $2$3.js$2');
		return code;
	} finally {
		process.emitWarning = emitWarning;
	}
}

/**
 * JSDoc tags reference types that no longer (or never did) exist in the target
 * language, so they are stripped while their descriptions are kept.
 */
function strip_jsdoc(content: string): string {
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
 * Strips the TypeScript from every `<script lang="ts">` block. The markup
 * around the scripts is left untouched so the original formatting is
 * preserved (e.g. double line breaks); only the script content is reprinted.
 */
function strip_svelte_scripts(contents: string): string {
	return contents.replace(
		/<script([^>]+)>([\s\S]+?)<\/script>/g,
		(match, attrs: string, script: string) => {
			const js = to_javascript(script)
				.trim()
				// indent each line so it sits correctly inside <script>
				.replace(/^(.)/gm, '\t$1');

			return `<script${attrs.replace(' lang="ts"', '')}>\n${js}\n</script>`;
		}
	);
}
