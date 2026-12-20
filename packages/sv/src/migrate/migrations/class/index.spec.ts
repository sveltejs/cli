import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { log } from '@clack/prompts';
import { expect, test, vi } from 'vitest';
import { prepareSvApi } from '../../../core/engine.ts';
import { createWorkspace } from '../../../core/workspace.ts';
import { getMigrationTaskCount, resetMigrationTaskCount } from '../../migration-task.ts';
import migration from './index.ts';
import classDirectives from './tasks/class.ts';
import { migrateClassDirectives } from './tasks/class/migrate.ts';

test('a spread alone requires manual work, not a dependency update or duplicate comments', () => {
	resetMigrationTaskCount();
	const input = '<div {...props} class:active class:disabled></div>';
	const { code, migrated } = migrateClassDirectives(input);
	expect(migrated).toBe(false);
	expect(code).toContain(input);
	expect(getMigrationTaskCount()).toBe(1);

	if (code) {
		expect(migrateClassDirectives(code).code).toBe(false);
		expect(getMigrationTaskCount()).toBe(1);
	}
});

test('manual review comments do not add whitespace in preformatted text', () => {
	const input = '<pre>first\n<span {...props} class:active>second</span></pre>';
	const { code } = migrateClassDirectives(input);
	expect(code).toContain('@migration-task');
	expect(code && code.replace(/<!--.*?-->/, '')).toBe(input);
});

test.each([
	'<svg class="icon" {Class} class:active></svg>',
	'<svg {...defaults} {Class} class:active></svg>',
	'<div {Class} class="card" class:active></div>',
	'<div class:favorite={await isFavorite()} class:selected></div>',
	'<div class="item-{await getSize()}" class:selected></div>',
	'<div class={classes} class:favorite={!(await isHidden())}></div>',
	'<div class:red={isRed()} class:active></div>',
	'<div class="item-{getSize()}" class:selected></div>',
	String.raw`<div class="before:content-['hello\_world']" class:hidden={false}></div>`,
	'<input defaultValue="x" class="{classes}" class:active={true}>',
	'<input type="checkbox" defaultChecked class="{classes}" class:active>'
])('keeps unsafe class combinations for manual review: %s', (input) => {
	const { code, migrated } = migrateClassDirectives(input);
	expect(migrated).toBe(false);
	expect(code).toContain('@migration-task');
	expect(code).toContain(input);
	if (code) expect(migrateClassDirectives(code).code).toBe(false);
});

test('can migrate a single awaited directive with a static base', () => {
	const input = '<div class="item" class:favorite={await isFavorite()}></div>';
	expect(migrateClassDirectives(input).code).toBe(
		`<div class={['item', { favorite: await isFavorite() }]}></div>`
	);
});

test.each([
	['<input class="card"disabled class:active>', `<input class={['card', { active }]} disabled>`],
	[
		'<input class="card" disabled class:active="{active}"checked>',
		`<input class={['card', { active }]} disabled checked>`
	],
	['<div class:active="{active}"id="card"></div>', '<div class={{ active }} id="card"></div>']
])('keeps adjacent attributes separate: %s', (input, expected) => {
	expect(migrateClassDirectives(input).code).toBe(expected);
});

test('requires the Svelte 5 migration for an explicit Svelte 4 workspace range', async () => {
	const requires = vi.fn();
	const devDependencies = { svelte: 'workspace:^4.2.0' };
	const { dependencyVersion } = await createWorkspace({
		cwd: '.',
		override: { dependencies: devDependencies }
	});
	await migration.setup({
		cwd: '.',
		dependencyVersion,
		pkg: { name: 'test', version: '1.0.0', devDependencies },
		requires
	});
	expect(requires).toHaveBeenCalledWith('svelte-5');
});

test.for([
	{
		pkg: { peerDependencies: { svelte: '^5.0.0' } },
		warning: /peerDependencies\.svelte.*5\.16\.3/
	},
	{
		pkg: { devDependencies: { svelte: '^5.57.3' }, peerDependencies: { svelte: '^5.0.0' } },
		warning: /peerDependencies\.svelte.*5\.16\.3/
	},
	{
		pkg: { peerDependencies: { svelte: '^5.0.0' } },
		inherited: '5.15.0',
		warning: /workspace.*5\.16\.3/
	},
	{ pkg: { dependencies: { svelte: 'file:../svelte-5' } }, warning: /file:.*5\.16\.3/ },
	{ pkg: { dependencies: { svelte: 'workspace:^5.0.0' } }, warning: /workspace:.*5\.16\.3/ },
	{
		pkg: { devDependencies: { svelte: 'patch:svelte@npm%3A5.61.1#./svelte.patch' } },
		warning: /patch:.*5\.16\.3/
	}
])(
	'warns without changing the declared range: $pkg',
	async ({ pkg, warning, inherited }, { onTestFinished }) => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-class-'));
		onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));
		const cwd = inherited ? path.join(root, 'ui') : root;
		if (inherited) {
			fs.writeFileSync(
				path.join(root, 'package.json'),
				JSON.stringify({ workspaces: ['ui'], devDependencies: { svelte: inherited } })
			);
			fs.mkdirSync(cwd);
		}
		fs.writeFileSync(path.join(cwd, 'package.json'), JSON.stringify(pkg));
		fs.writeFileSync(path.join(cwd, 'Widget.svelte'), '<div class:active></div>');
		const requires = vi.fn();
		const workspace = await createWorkspace({ cwd, packageManager: 'pnpm' });
		await migration.setup({
			cwd,
			pkg: { name: 'test', version: '1.0.0', ...pkg },
			dependencyVersion: workspace.dependencyVersion,
			requires
		});
		expect(requires).not.toHaveBeenCalled();

		const { sv, finalize } = prepareSvApi(workspace);
		const warn = vi.spyOn(log, 'warn').mockImplementation(() => {});
		onTestFinished(() => warn.mockRestore());
		await classDirectives.run({ ...workspace, sv });
		expect(warn).toHaveBeenCalledWith(expect.stringMatching(warning));
		if (inherited) {
			expect(warn).toHaveBeenCalledWith(
				expect.stringMatching(/peerDependencies\.svelte.*5\.16\.3/)
			);
		}
		expect((await finalize()).modifiedFiles).toEqual(new Set(['Widget.svelte']));
	}
);

test('skips nested packages and warns once per package', async ({ onTestFinished }) => {
	const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-class-'));
	onTestFinished(() => fs.rmSync(cwd, { recursive: true, force: true }));
	const child = path.join(cwd, 'packages', 'legacy');
	fs.mkdirSync(path.join(child, 'src'), { recursive: true });
	fs.writeFileSync(path.join(cwd, 'package.json'), '{"devDependencies":{"svelte":"5.61.1"}}');
	fs.writeFileSync(path.join(child, 'package.json'), '{"devDependencies":{"svelte":"5.15.0"}}');
	for (const file of ['Widget.svelte', 'Other.svelte']) {
		fs.writeFileSync(path.join(child, 'src', file), '<div class:active></div>');
	}
	const workspace = await createWorkspace({ cwd, packageManager: 'pnpm' });
	const { sv, finalize } = prepareSvApi(workspace);
	const warn = vi.spyOn(log, 'warn').mockImplementation(() => {});
	onTestFinished(() => warn.mockRestore());
	await classDirectives.run({ ...workspace, sv });
	expect((await finalize()).modifiedFiles.size).toBe(0);
	expect(warn).toHaveBeenCalledExactlyOnceWith(
		`Skipped nested package ${child}. Run the migration separately in that directory.`
	);
});
