import { expect, test } from 'vitest';
import { processTemplateFiles, type File } from '../scaffold.ts';

const file = (name: string, contents: string): File => ({ name, contents });

const game_ts = `import { words } from './words.server.ts';

/**
 * Create a game
 * @param {string | undefined} serialized
 */
export function game(serialized: string | undefined = undefined): string {
	/** @type {string[]} */
	const guesses = [];
	return serialized ?? words[0];
}
`;

test.for([
	{
		types: 'typescript' as const,
		name: 'game.ts',
		keepsParam: false,
		keepsTypeCast: false,
		keepsImportExt: true,
		keepsSignature: true
	},
	{
		types: 'checkjs' as const,
		name: 'game.js',
		keepsParam: true,
		keepsTypeCast: true,
		keepsImportExt: false,
		keepsSignature: false
	},
	{
		types: 'none' as const,
		name: 'game.js',
		keepsParam: false,
		keepsTypeCast: false,
		keepsImportExt: false,
		keepsSignature: false
	}
])(
	'derives game.ts for $types',
	({ types, name, keepsParam, keepsTypeCast, keepsImportExt, keepsSignature }) => {
		const [game] = processTemplateFiles([file('game.ts', game_ts)], types);

		expect(game.name).toBe(name);
		// descriptions are kept, tags only for `checkjs`
		expect(game.contents).toContain('Create a game');
		expect(game.contents.includes('@param')).toBe(keepsParam);
		expect(game.contents.includes('@type')).toBe(keepsTypeCast);
		expect(game.contents.includes('./words.server.ts')).toBe(keepsImportExt);
		expect(game.contents.includes('./words.server.js')).toBe(!keepsImportExt);
		expect(game.contents.includes('serialized: string | undefined')).toBe(keepsSignature);
		expect(game.contents.includes('): string {')).toBe(keepsSignature);
		if (!keepsSignature) {
			expect(game.contents).toContain('export function game(serialized = undefined) {');
		}
	}
);

test.for([
	{ types: 'typescript' as const, name: 'tsconfig.json' },
	{ types: 'checkjs' as const, name: 'jsconfig.json' },
	{ types: 'none' as const, name: 'jsconfig.json' }
])('renames the tsconfig for $types', ({ types, name }) => {
	const [config] = processTemplateFiles([file('tsconfig.json', '{}')], types);
	expect(config.name).toBe(name);
});

test('keeps only `app.d.ts` for checkjs, nothing for none', () => {
	const files = [
		file('src/app.d.ts', 'declare module "x";'),
		file('src/other.d.ts', 'declare module "y";')
	];

	const typescript = processTemplateFiles(files, 'typescript');
	expect(typescript.map((f) => f.name)).toEqual(['src/app.d.ts', 'src/other.d.ts']);

	const checkjs = processTemplateFiles(files, 'checkjs');
	expect(checkjs.map((f) => f.name)).toEqual(['src/app.d.ts']);

	const none = processTemplateFiles(files, 'none');
	expect(none).toEqual([]);
});

test('derives the package.json variant', () => {
	const pkg = JSON.stringify({
		scripts: {
			check: 'svelte-kit sync && svelte-check --tsconfig ./tsconfig.json',
			'check:watch': 'svelte-kit sync && svelte-check --tsconfig ./tsconfig.json --watch',
			build: 'vite build'
		},
		devDependencies: { 'svelte-check': '^4.0.0', typescript: '^6.0.0' }
	});

	const checkjs = JSON.parse(
		processTemplateFiles([file('package.json', pkg)], 'checkjs')[0].contents
	);
	expect(checkjs.scripts.check).toContain('./jsconfig.json');
	expect(checkjs.devDependencies.typescript).toBe('^6.0.0');

	const none = JSON.parse(processTemplateFiles([file('package.json', pkg)], 'none')[0].contents);
	expect(none.scripts.check).toBeUndefined();
	expect(none.scripts.build).toBe('vite build');
	expect(none.devDependencies.typescript).toBeUndefined();
	expect(none.devDependencies['svelte-check']).toBeUndefined();
});

const counter_svelte = `<script lang="ts">
	let count: number = $state(0);
</script>

<button onclick={() => count++}>
	{count}
</button>
`;

test.for([
	{ types: 'typescript' as const, stripped: false },
	{ types: 'checkjs' as const, stripped: true },
	{ types: 'none' as const, stripped: true }
])('derives the svelte component for $types', ({ types, stripped }) => {
	const [component] = processTemplateFiles([file('Counter.svelte', counter_svelte)], types);

	expect(component.name).toBe('Counter.svelte');
	// the typescript variant keeps the script block verbatim
	expect(component.contents.includes('lang="ts"')).toBe(!stripped);
	expect(component.contents.includes('let count: number')).toBe(!stripped);
	expect(component.contents).toContain('$state(0)');
	// markup is preserved as-is
	expect(component.contents).toContain('<button onclick={() => count++}>');
});

test('strips erased statements but keeps bare control statements', () => {
	const source = `export function f(items: string[]): void {
	for (const item of items) {
		if (item === '') continue;
		if (item === 'x') break;
	}
	foo as Bar;
	return;
}
`;
	const [js] = processTemplateFiles([file('f.ts', source)], 'none');
	expect(js.name).toBe('f.js');
	// erased type-assertion statement is removed...
	expect(js.contents).not.toContain('as Bar');
	// ...but real bare control statements survive
	expect(js.contents).toContain('continue;');
	expect(js.contents).toContain('break;');
	expect(js.contents).toContain('return;');
});

test('passes language-independent files through', () => {
	const files = [
		file('src/routes/layout.css', 'body { color: red; }'),
		file('README.md', '# sv'),
		file('static/robots.txt', 'User-agent: *')
	];

	const processed = processTemplateFiles(files, 'checkjs');
	expect(processed).toEqual(files);
});
