import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { log } from '@clack/prompts';
import { expect, test, vi } from 'vitest';
import { prepareSvApi } from '../../../core/engine.ts';
import { createWorkspace } from '../../../core/workspace.ts';
import { getMigrationTaskCount, resetMigrationTaskCount } from '../../migration-task.ts';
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

test('warns about unsupported Svelte peers even with a recent devDependency', async ({
	onTestFinished
}) => {
	const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-class-'));
	onTestFinished(() => fs.rmSync(cwd, { recursive: true, force: true }));
	const pkg = { devDependencies: { svelte: '^5.57.3' }, peerDependencies: { svelte: '^5.0.0' } };
	fs.writeFileSync(path.join(cwd, 'package.json'), JSON.stringify(pkg));
	fs.writeFileSync(path.join(cwd, 'Widget.svelte'), '<div class:active></div>');
	const workspace = await createWorkspace({ cwd, packageManager: 'pnpm' });
	const { sv, finalize } = prepareSvApi(workspace);
	const warn = vi.spyOn(log, 'warn').mockImplementation(() => {});
	onTestFinished(() => warn.mockRestore());
	await classDirectives.run({ ...workspace, sv });
	expect(warn).toHaveBeenCalledWith(expect.stringMatching(/peerDependencies.svelte.*5\.16\.3/));
	expect(finalize().modifiedFiles).toEqual(new Set(['Widget.svelte']));
});
