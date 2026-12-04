import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compile } from 'svelte/compiler';
import { afterEach, describe, expect, test } from 'vitest';
import { migrateConstTags } from './tasks/const/migrate.ts';
import { loadRunesOption } from './tasks/const/runes-option.ts';

const RUNES = '<script>\n\tlet { a, b, items } = $props();\n</script>\n\n';
const LEGACY = '<script>\n\texport let a;\n</script>\n\n';
const NO_RUNES = "<script>\n\timport { a } from './a.js';\n</script>\n\n";

const TAG = '{#if a}{@const x = a}{x}{/if}';
const MIGRATED_TAG = '{#if a}{const x = $derived(a)}{x}{/if}';

describe('migrateConstTags', () => {
	test.each([
		['a simple value', '{@const x = a}', '{const x = $derived(a)}'],
		['destructuring', '{@const { x, y = 1 } = a}', '{const { x, y = 1 } = $derived(a)}'],
		['a function', '{@const x = () => a}', '{const x = $derived(() => a)}'],
		['braces in strings', '{@const x = `}${a}{` + "}"}', '{const x = $derived(`}${a}{` + "}")}'],
		['multiple lines', '{@const x = [\n\ta\n]}', '{const x = $derived([\n\ta\n])}'],
		['whitespace', '{@const   x   =   a   }', '{const   x   =   $derived(a)   }'],
		['parentheses', '{@const x = (a + b)}', '{const x = ($derived(a + b))}'],
		['a sequence', '{@const x = (a, b)}', '{const x = ($derived((a, b)))}'],
		['a leading comment', '{@const x = /* c */ a}', '{const x = /* c */ $derived(a)}'],
		['a trailing comment', '{@const x = a /* c */}', '{const x = $derived(a /* c */)}'],
		['a trailing line comment', '{@const x = a // c\n}', '{const x = $derived(a // c\n)}'],
		[
			'a trailing comment after parentheses',
			'{@const x = (a, b) /* c */}',
			'{const x = ($derived((a, b) /* c */))}'
		],
		[
			'a trailing comment that looks like a line comment',
			'{@const x = a /* https://svelte.dev */ }',
			'{const x = $derived(a /* https://svelte.dev */ )}'
		]
	])('migrates %s', (_, tag, expected) => {
		const migrated = migrateConstTags(`${RUNES}{#if a}${tag}{x}{/if}`, undefined);

		expect(migrated).toBe(`${RUNES}{#if a}${expected}{x}{/if}`);
		expectToCompile(migrated);
	});

	test('migrates TypeScript', () => {
		const script = '<script lang="ts">\n\tlet { a }: { a: number } = $props();\n</script>\n\n';
		const migrated = migrateConstTags(
			`${script}{#if a}{@const x: number = a as number}{x}{/if}`,
			undefined
		);

		expect(migrated).toBe(`${script}{#if a}{const x: number = $derived(a as number)}{x}{/if}`);
		expectToCompile(migrated);
	});

	test('keeps positions in line with the source after a preprocessed style', () => {
		const style = '<style lang="scss">\n\t$color: red;\n\tp { color: $color; }\n</style>\n\n';

		expect(migrateConstTags(RUNES + style + TAG, undefined)).toBe(RUNES + style + MIGRATED_TAG);
	});

	test('leaves text that only looks like a tag alone', () => {
		const lookalike = "<!-- {@const x = a} -->\n<p>{'{@const x = a}'}</p>\n";

		expect(migrateConstTags(RUNES + lookalike, undefined)).toBe(false);
		expect(migrateConstTags(RUNES + lookalike + TAG, undefined)).toBe(
			RUNES + lookalike + MIGRATED_TAG
		);
	});

	describe('runes mode', () => {
		// [component, `compilerOptions.runes`, whether the component is in runes mode]
		test.each<[string, string, boolean | undefined, boolean]>([
			['a component that uses runes', RUNES, undefined, true],
			['a component that only uses runes in the template', '{$effect.tracking()}', undefined, true],
			['a component without runes', NO_RUNES, undefined, false],
			['a legacy component', LEGACY, undefined, false],
			[
				'a store that is named like a rune',
				"<script>\n\timport { state } from './state.js';\n</script>\n\n{$state.a}",
				undefined,
				false
			],
			['a component without runes when runes mode is forced', NO_RUNES, true, true],
			['a component that uses runes when legacy mode is forced', RUNES, false, false],
			['a component that opts in', `<svelte:options runes />\n\n${NO_RUNES}`, undefined, true],
			[
				'a component that opts in when legacy mode is forced',
				`<svelte:options runes />\n\n${NO_RUNES}`,
				false,
				true
			],
			['a component that opts out', `<svelte:options runes={false} />\n\n${NO_RUNES}`, true, false]
		])('%s', (_, component, runes, expected) => {
			const migrated = migrateConstTags(component + TAG, runes);

			expect(migrated).toBe(expected ? component + MIGRATED_TAG : false);

			// make sure that these are the components the compiler considers to be in runes mode
			const { metadata } = compile(component + TAG, {
				generate: false,
				runes,
				warningFilter: () => false
			});
			expect(metadata.runes).toBe(expected);
		});
	});
});

describe('loadRunesOption', () => {
	const directories: string[] = [];

	afterEach(() => {
		for (const directory of directories.splice(0)) {
			fs.rmSync(directory, { recursive: true, force: true });
		}
	});

	/** A project whose dependencies aren't installed, so the config can only be a `svelte.config.js`. */
	function project(config?: string) {
		const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-migrate-const-'));
		directories.push(cwd);

		fs.writeFileSync(path.join(cwd, 'package.json'), '{ "type": "module" }');
		if (config) fs.writeFileSync(path.join(cwd, 'svelte.config.js'), config);

		return loadRunesOption(cwd);
	}

	const component = '/project/src/App.svelte';
	const legacy = '/project/src/legacy/Old.svelte';
	const dependency = '/project/node_modules/library/Component.svelte';

	test('loads a boolean', async () => {
		const forced = await project('export default { compilerOptions: { runes: true } };');
		const disabled = await project('export default { compilerOptions: { runes: false } };');

		expect(forced(component)).toBe(true);
		expect(disabled(component)).toBe(false);
	});

	test('loads a function of the filename', async () => {
		// what `sv create` adds
		const runes = await project(`export default {
	compilerOptions: {
		runes: ({ filename }) =>
			filename.split(/[/\\\\]/).includes('node_modules') ? undefined : true
	}
};`);

		expect(runes(component)).toBe(true);
		expect(runes(dependency)).toBe(undefined);
	});

	test('loads a function that uses the rest of the config', async () => {
		const runes = await project(`import path from 'node:path';

const legacy = path.posix.join('src', 'legacy');

export default {
	compilerOptions: {
		runes: ({ filename }) => !filename.includes(legacy)
	}
};`);

		expect(runes(component)).toBe(true);
		expect(runes(legacy)).toBe(false);
	});

	test('is unset without a config', async () => {
		const runes = await project();

		expect(runes(component)).toBe(undefined);
	});

	test('is unset when the config does not set it', async () => {
		const runes = await project('export default { compilerOptions: { dev: true } };');

		expect(runes(component)).toBe(undefined);
	});

	test('is unset when the config cannot be loaded', async () => {
		const runes = await project(
			"import 'a-dependency-that-is-not-installed';\n\nexport default { compilerOptions: { runes: true } };"
		);

		expect(runes(component)).toBe(undefined);
	});
});

/** Declaration tags are stricter than `{@const ...}` about what they accept. */
function expectToCompile(component: string | false) {
	if (component === false) throw new Error('Expected the component to be migrated');

	const { metadata } = compile(component, { generate: false, warningFilter: () => false });
	expect(metadata.runes).toBe(true);
}
