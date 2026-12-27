/**
 * Reads generated `.d.mts` files and writes compact `api-surface.md` snapshots per package.
 *
 * Strips region/source-map directives, non-deprecated block comments, import-only lines,
 * and excess blank lines. Blocks mentioning `@deprecated` are kept verbatim.
 *
 * Sorts top-level declarations by name, so source reorganizations that only reorder
 * declarations don't show up as snapshot diffs.
 *
 * @remarks
 * Run: `node scripts/generate-api-surface.js` — or via root `postbuild` after `pnpm build`.
 * Output is formatted with Oxfmt using the repo root `oxfmt.config.ts` so it matches `pnpm format`.
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { format } from 'oxfmt';
import oxfmtConfig from '../oxfmt.config.ts';

const ROOT = path.resolve(import.meta.dirname, '..');

const ZIMMERFRAME_MODULE = /declare module 'zimmerframe'/g;
// Swallows the line break the comment sat on, so stripping it doesn't leave a blank line.
const JSDOC_BLOCK = /\n?[ \t]*\/\*\*[\s\S]*?\*\//g;
const ZIMMERFRAME_WALKER_ALIAS = /index_d_exports\S* as Walker/g;

const packages = [
	{
		// Self-contained DTS from the single-entry api-surface build (see tsdown.config.ts).
		// The published `dist/src/index.d.mts` only re-exports names from a shared chunk,
		// so it would not capture signatures for `defineAddon`, `officialAddons`, etc.
		name: 'sv',
		dts: 'packages/sv/dts-api-surface/index/index.d.mts',
		out: 'packages/sv/api-surface.md'
	},
	{
		name: 'sv (testing)',
		dts: 'packages/sv/dts-api-surface/testing/testing.d.mts',
		out: 'packages/sv/api-surface-testing.md',
		// `testing.ts` re-exports most of the root entry, so its DTS repeats those declarations
		// verbatim. Keeping both copies makes every shared change show up twice in review.
		dedupeAgainst: 'sv'
	},
	{
		name: '@sveltejs/sv-utils',
		dts: 'packages/sv-utils/dist/index.d.mts',
		out: 'packages/sv-utils/api-surface.md'
	},
	{
		// Subset of the root entry, so no snapshot - it only needs the zimmerframe fix.
		name: '@sveltejs/sv-utils (browser)',
		dts: 'packages/sv-utils/dist/browser.d.mts',
		out: null
	}
];

/**
 * Remove `//#region` / `//#endregion` lines emitted by the DTS bundler.
 * @param {string} source
 * @returns {string}
 */
function stripRegionDirectives(source) {
	return source
		.split('\n')
		.filter((line) => !/^\s*\/\/#(region|endregion)\b/.test(line))
		.join('\n');
}

/**
 * Remove `//# sourceMappingURL=...` lines from declaration emit.
 * @param {string} source
 * @returns {string}
 */
function stripSourceMappingUrl(source) {
	return source
		.split('\n')
		.filter((line) => !/^\s*\/\/#\s*sourceMappingURL=/.test(line))
		.join('\n');
}

/**
 * Remove slash-star-star block comments unless they contain `@deprecated` (full block kept).
 * @param {string} source
 * @returns {string}
 */
function stripJsDoc(source) {
	return source.replace(JSDOC_BLOCK, (match) => {
		if (/@deprecated\b/.test(match)) {
			return match;
		}
		return '';
	});
}

/**
 * Drop top-level `import …` lines (types-only noise in the snapshot).
 * @param {string} source
 * @returns {string}
 */
function stripImportLines(source) {
	return source
		.split('\n')
		.filter((line) => !line.match(/^import\s/))
		.join('\n');
}

/**
 * Collapse three or more consecutive newlines to two.
 * @param {string} source
 * @returns {string}
 */
function collapseBlankLines(source) {
	return source.replace(/\n{3,}/g, '\n\n');
}

/**
 * Apply all cleaning steps to declaration text.
 * @param {string} source
 * @returns {string}
 */
function clean(source) {
	let result = stripRegionDirectives(source);
	result = stripSourceMappingUrl(result);
	result = stripJsDoc(result);
	result = stripImportLines(result);
	result = collapseBlankLines(result);
	result = zimmerframeFix(result);
	return result.trim() + '\n';
}

/**
 * Workaround, not a fix: the dts bundler emits `export * as Walker from 'zimmerframe'` as an
 * ambient `declare module 'zimmerframe'` block while the export list still points at the internal
 * chunk name, so `Walker.Visitors` / `Walker.Context` resolve to nothing for consumers.
 * The real fix belongs upstream: https://github.com/sveltejs/svelte/issues/17520
 * Delete this workaround once that lands.
 * @param {string} source
 * @returns {string}
 */
function zimmerframeFix(source) {
	const declarations = source.match(ZIMMERFRAME_MODULE) ?? [];
	if (declarations.length === 0) return source;

	const aliases = source.match(ZIMMERFRAME_WALKER_ALIAS) ?? [];
	if (declarations.length !== 1 || aliases.length !== 1) {
		throw new Error(
			`zimmerframe workaround no longer matches the bundler output: found ${declarations.length} \`declare module 'zimmerframe'\` block(s) and ${aliases.length} \`… as Walker\` export alias(es), expected exactly 1 of each.\n` +
				'Either the dts bundler changed its output, or the upstream bug is fixed and this workaround should be deleted (see the comment on zimmerframeFix).'
		);
	}

	return source
		.replace(ZIMMERFRAME_MODULE, 'declare namespace zimmerframe')
		.replace(ZIMMERFRAME_WALKER_ALIAS, 'zimmerframe as Walker');
}

const LEADING_EXPORT = /^export\s+/;
const DECLARATION_HEADER =
	/^(?:export\s+)?(?:declare\s+)?(?:abstract\s+)?(?:type|interface|class|function|const|let|var|enum|namespace)\s+([A-Za-z0-9_$]+)/;
const MODULE_HEADER = /^(?:export\s+)?(?:declare\s+)?module\s+(['"][^'"]+['"])/;
// Block statements whose closing `}` ends the declaration (unlike `type X = { … }`,
// where a `}` can be mid-statement, e.g. a union member).
const BLOCK_HEADER =
	/^(?:export\s+)?(?:declare\s+)?(?:abstract\s+)?(?:interface|class|enum|namespace|module)\b/;
const COMMENT_LINE = /^\s*(?:\/\*|\*|\/\/)/;

/**
 * Comparison form of a declaration: `export` is dropped so a declaration shared between two
 * entries still matches when only one of them re-exports it.
 * @param {string} text
 * @returns {string}
 */
function normalizeBlock(text) {
	return text.trim().replace(LEADING_EXPORT, '');
}

/**
 * Split cleaned declaration text into top-level blocks, keyed by declared name.
 * Anything that isn't a named declaration (export lists, comments) stays in `rest`.
 *
 * `<`/`>` of generics aren't tracked, so statements are only flushed when complete:
 * a line ending with `;` at depth 0, or the `}` closing a block statement
 * ({@link BLOCK_HEADER}). That keeps union members (`| { … } | { … };`) and generic
 * tails (`>;`) attached to their declaration instead of becoming stray fragments.
 * Comment lines attach forward to the declaration that follows them.
 * @param {string} source
 * @returns {{ blocks: Array<{ name: string | null, text: string }> }}
 */
function splitTopLevelBlocks(source) {
	/** @type {Array<{ name: string | null, text: string }>} */
	const blocks = [];
	let depth = 0;
	let headerOpen = false;
	/** @type {string[]} */
	let current = [];

	for (const line of source.split('\n')) {
		if (depth <= 0 && line.trim() === '') continue;
		const headerHere = depth === 0 && BLOCK_HEADER.test(line) && /\{\s*$/.test(line);
		current.push(line);
		for (const char of line) {
			if (char === '{' || char === '(' || char === '[') depth++;
			else if (char === '}' || char === ')' || char === ']') depth--;
		}
		if (headerHere) headerOpen = true;
		if (depth > 0) continue;
		// Comment lines attach to the declaration that follows them (kept `@deprecated`
		// JSDoc, pointer comments), so they must not flush as a standalone block.
		if (COMMENT_LINE.test(line)) continue;
		const complete = /[;]\s*$/.test(line) || (headerOpen && /}\s*$/.test(line));
		if (!complete) continue;
		headerOpen = false;

		const text = current.join('\n');
		if (text.trim() !== '') {
			const trimmed = text.trim();
			const name =
				trimmed.match(DECLARATION_HEADER)?.[1] ?? trimmed.match(MODULE_HEADER)?.[1] ?? null;
			blocks.push({ name, text });
		}
		current = [];
	}

	if (current.length > 0) blocks.push({ name: null, text: current.join('\n') });
	return { blocks };
}

/**
 * Drop declarations that already appear, byte-identical, in another package's surface.
 * The dropped names are listed in a single pointer comment instead.
 * @param {string} cleaned
 * @param {string} otherName
 * @param {Map<string, string>} otherBlocks declared name -> declaration text
 * @returns {string}
 */
function dedupeAgainst(cleaned, otherName, otherBlocks) {
	/** @type {string[]} */
	const shared = [];
	const kept = splitTopLevelBlocks(cleaned).blocks.filter(({ name, text }) => {
		if (!name || otherBlocks.get(name) !== normalizeBlock(text)) return true;
		shared.push(name);
		return false;
	});

	if (shared.length === 0) return cleaned;

	const pointer = `// Identical to \`${otherName}\`, see its api-surface: ${shared.sort().join(', ')}\n`;
	return pointer + collapseBlankLines(kept.map(({ text }) => text).join('\n')).trim() + '\n';
}

/**
 * Sort key of a block: its declared name. Blocks starting with a kept `@deprecated`
 * JSDoc comment don't match {@link DECLARATION_HEADER} on the first line, so skip
 * comment lines before matching. Returns `null` for non-declaration blocks
 * (export lists, pointer comments).
 *
 * Deliberately separate from the `name` used for dedupe matching: deprecated
 * declarations stay excluded from dedupe, they only get a sort order.
 * @param {{ name: string | null, text: string }} block
 * @returns {string | null}
 */
function blockSortKey({ name, text }) {
	if (name) return name;
	for (const line of text.split('\n')) {
		if (line.trim() === '' || COMMENT_LINE.test(line)) continue;
		return line.match(DECLARATION_HEADER)?.[1] ?? line.match(MODULE_HEADER)?.[1] ?? null;
	}
	return null;
}

/**
 * Sort the member names of a top-level `export { … }` / `export type { … }` list,
 * so reordering exports in the source doesn't churn the snapshot either. Members
 * keep their `type` markers and `as` aliases, sorted byte-wise on collapsed text.
 * @param {string} text
 * @returns {string}
 */
function sortExportList(text) {
	const match = text.match(/^(\s*export\s+(?:type\s+)?\{)([\s\S]*)(\}[^}]*$)/);
	if (!match) return text;
	const members = match[2]
		.split(',')
		.map((item) => item.trim())
		.filter((item) => item !== '');
	if (members.length <= 1) return text;
	/**
	 * @param {string} item
	 */
	const sortKey = (item) => item.replace(/\s+/g, ' ');
	members.sort((a, b) => {
		const ka = sortKey(a);
		const kb = sortKey(b);
		return ka < kb ? -1 : ka > kb ? 1 : 0;
	});
	return match[1] + '\n' + members.map((item) => '\t' + item).join(',\n') + '\n' + match[3];
}

/**
 * Reorder top-level blocks into a canonical order, so reorganizing the source
 * (moving exports between modules, changing import order) doesn't churn the
 * snapshots when the API itself is unchanged.
 *
 * Named declarations are sorted by declared name, byte-wise (locale-independent),
 * with a stable sort keeping same-name blocks (overloads) in their original order.
 * Non-declaration blocks (`export { … }` lists) keep their original relative
 * order, hoisted to the top.
 * @param {string} cleaned
 * @returns {string}
 */
function sortBlocks(cleaned) {
	const { blocks } = splitTopLevelBlocks(cleaned);
	/** @type {Array<{ name: string | null, text: string, key: string }>} */
	const named = [];
	/** @type {Array<{ name: string | null, text: string }>} */
	const rest = [];

	for (const block of blocks) {
		const key = blockSortKey(block);
		if (key === null) rest.push({ ...block, text: sortExportList(block.text) });
		else named.push({ ...block, key });
	}

	named.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

	return (
		[...rest, ...named]
			.map(({ text }) => text)
			.join('\n\n')
			.trim() + '\n'
	);
}

/**
 * Format a file with repo Oxfmt options.
 * @param {string} absPath absolute path to the markdown file
 * @returns {Promise<void>}
 */
async function formatWithOxfmt(absPath) {
	const raw = fs.readFileSync(absPath, 'utf8');

	const formatted = (await format(absPath, raw, oxfmtConfig)).code;
	fs.writeFileSync(absPath, formatted, 'utf8');
}

/**
 * Collect names marked `@deprecated` in chunk files imported by the entry .d.mts.
 * Returns a Set of exported names whose declarations carry `@deprecated`.
 * @param {string} entrySource
 * @param {string} entryDir
 * @returns {Set<string>}
 */
function collectDeprecatedFromChunks(entrySource, entryDir) {
	/** @type {Set<string>} */
	const deprecated = new Set();

	// match: import { A as Foo, B as Bar } from "../chunk.mjs";
	const importRe = /^import\s+\{([^}]+)\}\s+from\s+"([^"]+)"/gm;
	let m;
	while ((m = importRe.exec(entrySource))) {
		const specifiers = m[1];
		const chunkRel = m[2];
		const chunkPath = path.resolve(entryDir, chunkRel.replace(/\.mjs$/, '.d.mts'));
		if (!fs.existsSync(chunkPath)) continue;

		const chunkSrc = fs.readFileSync(chunkPath, 'utf8');

		// collect full type names marked @deprecated in the chunk
		const deprecatedNames = new Set();
		// Match /** @deprecated ... */ directly followed by a top-level type declaration
		// The [^{}]* ensures we don't cross type body boundaries
		const depRe = /\/\*\*\s*@deprecated[^{}]*?\*\/\s*(?:export\s+)?type\s+(\w+)/g;
		let dm;
		while ((dm = depRe.exec(chunkSrc))) {
			deprecatedNames.add(dm[1]);
		}

		// map import specifiers (alias as ExportedName) back to chunk names
		// entry: "d as ConditionDefinition" -> chunk exports "ConditionDefinition as d"
		// so we check if ExportedName is deprecated in the chunk
		for (const spec of specifiers.split(',')) {
			const parts = spec.trim().split(/\s+as\s+/);
			if (parts.length !== 2) continue;
			const exportedName = parts[1];
			if (deprecatedNames.has(exportedName)) {
				deprecated.add(exportedName);
			}
		}
	}
	return deprecated;
}

/**
 * Annotate `type Foo` entries in the export block with `/** @deprecated *\/` if
 * the underlying declaration was marked deprecated in a chunk file.
 * @param {string} cleaned
 * @param {Set<string>} deprecated
 * @returns {string}
 */
function annotateDeprecatedExports(cleaned, deprecated) {
	if (deprecated.size === 0) return cleaned;
	// match "type Name" inside export { ... } blocks
	return cleaned.replace(/\btype\s+(\w+)/g, (match, name) => {
		if (deprecated.has(name)) {
			return `/** @deprecated */ type ${name}`;
		}
		return match;
	});
}

/** @returns {Promise<number>} number of api-surface files written */
export async function generateApiSurface() {
	let generated = 0;
	/** @type {Map<string, Map<string, string>>} package name -> (declared name -> declaration text) */
	const surfaces = new Map();

	for (const pkg of packages) {
		if (!pkg.out) continue;
		const dtsPath = path.resolve(ROOT, pkg.dts);
		if (!fs.existsSync(dtsPath)) {
			console.warn(`  skipped ${pkg.name} - ${pkg.dts} not found (run build first)`);
			continue;
		}

		const raw = fs.readFileSync(dtsPath, 'utf8');
		const deprecated = collectDeprecatedFromChunks(raw, path.dirname(dtsPath));
		let cleaned = clean(raw);
		cleaned = annotateDeprecatedExports(cleaned, deprecated);
		cleaned = sortBlocks(cleaned);

		surfaces.set(
			pkg.name,
			new Map(
				splitTopLevelBlocks(cleaned)
					.blocks.filter(({ name }) => name)
					.map(({ name, text }) => [/** @type {string} */ (name), normalizeBlock(text)])
			)
		);

		const other = pkg.dedupeAgainst && surfaces.get(pkg.dedupeAgainst);
		if (pkg.dedupeAgainst && !other) {
			throw new Error(
				`"${pkg.name}" dedupes against "${pkg.dedupeAgainst}", which must be generated before it.`
			);
		}
		if (other) cleaned = dedupeAgainst(cleaned, pkg.dedupeAgainst, other);

		const header =
			`# ${pkg.name} - Public API Surface\n\n` +
			`<!-- auto-generated by scripts/generate-api-surface.js - do not edit -->\n\n` +
			'```ts\n';
		const footer = '```\n';

		const outPath = path.resolve(ROOT, pkg.out);
		fs.writeFileSync(outPath, header + cleaned + footer, 'utf8');
		await formatWithOxfmt(outPath);
		generated++;
		console.log(`  ${pkg.name} -> ${pkg.out}`);
	}

	if (generated === 0) {
		console.warn('No .d.mts files found - run `pnpm build` first.');
		process.exit(1);
	}

	return generated;
}

/** Applies {@link zimmerframeFix} to the built `.d.mts` files, so shipped types match the snapshot. */
export function fixDtsModuleDeclarations() {
	for (const pkg of packages) {
		const dtsPath = path.resolve(ROOT, pkg.dts);
		if (!fs.existsSync(dtsPath)) continue;

		let content = fs.readFileSync(dtsPath, 'utf8');
		const original = content;
		content = zimmerframeFix(content);

		if (content !== original) {
			fs.writeFileSync(dtsPath, content, 'utf8');
			console.log(`  fixed: ${pkg.dts}`);
		}
	}
}

const isMain = process.argv[1] && import.meta.filename === path.resolve(process.argv[1]);

if (isMain) {
	fixDtsModuleDeclarations();
	generateApiSurface().catch((err) => {
		console.error(err);
		process.exit(1);
	});
}
