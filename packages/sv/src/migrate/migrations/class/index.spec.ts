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
	'<div class:favorite={await isFavorite()} class:selected></div>',
	'<div class="item-{await getSize()}" class:selected></div>',
	'<div class={classes} class:favorite={!(await isHidden())}></div>'
])('keeps separately tracked async classes for manual review: %s', (input) => {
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

test.for([
	{
		pkg: { devDependencies: { svelte: '^5.57.3' }, peerDependencies: { svelte: '^5.0.0' } },
		warning: /peerDependencies\.svelte.*5\.16\.3/
	},
	{ pkg: { devDependencies: { svelte: 'catalog:' } }, warning: /catalog:.*5\.16\.3/ },
	{ pkg: { dependencies: { svelte: 'catalog:svelte4' } }, warning: /catalog:svelte4.*5\.16\.3/ }
])(
	'warns without changing the declared range: $pkg',
	async ({ pkg, warning }, { onTestFinished }) => {
		const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-class-'));
		onTestFinished(() => fs.rmSync(cwd, { recursive: true, force: true }));
		fs.writeFileSync(path.join(cwd, 'package.json'), JSON.stringify(pkg));
		fs.writeFileSync(path.join(cwd, 'Widget.svelte'), '<div class:active></div>');
		const requires = vi.fn();
		await migration.setup({ cwd, pkg: { name: 'test', version: '1.0.0', ...pkg }, requires });
		expect(requires).not.toHaveBeenCalled();

		const workspace = await createWorkspace({ cwd, packageManager: 'pnpm' });
		const { sv, finalize } = prepareSvApi(workspace);
		const warn = vi.spyOn(log, 'warn').mockImplementation(() => {});
		onTestFinished(() => warn.mockRestore());
		await classDirectives.run({ ...workspace, sv });
		expect(warn).toHaveBeenCalledWith(expect.stringMatching(warning));
		expect(finalize().modifiedFiles).toEqual(new Set(['Widget.svelte']));
	}
);
