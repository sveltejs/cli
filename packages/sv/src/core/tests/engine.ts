import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { defineAddon, defineAddonOptions, type LoadedAddon } from '../config.ts';
import { applyAddons, prepareSvApi, setupAddons, withOptionDefaults } from '../engine.ts';
import { createWorkspace } from '../workspace.ts';

function makeWorkspace() {
	const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-engine-'));
	fs.writeFileSync(path.join(cwd, 'package.json'), '{"name":"t","private":true}');
	return cwd;
}
const loaded = (a: ReturnType<typeof defineAddon<any, any>>): LoadedAddon => ({
	reference: { specifier: a.id, options: [], source: { kind: 'official', id: a.id } },
	addon: a
});
const dep = defineAddon({
	id: 'dep',
	options: defineAddonOptions().build(),
	run: ({ cancel }) => cancel('nope')
});

describe('applyAddons cancel propagation', () => {
	it("skips addons whose 'dependsOn' was canceled", async () => {
		const child = defineAddon({
			id: 'child',
			options: defineAddonOptions().build(),
			setup: ({ dependsOn }) => dependsOn('dep'),
			run: () => expect.fail('child should not have run')
		});
		const workspace = await createWorkspace({ cwd: makeWorkspace() });
		const addons = [loaded(dep), loaded(child)];
		const { status } = await applyAddons({
			loadedAddons: addons,
			workspace,
			setupResults: await setupAddons(addons, workspace),
			options: { dep: {}, child: {} }
		});
		expect(status.dep).toEqual(['nope']);
		expect(status.child).toEqual(["Because dependency 'dep' was canceled"]);
	});

	it("does not skip addons that only 'runsAfter' a canceled addon", async () => {
		let ran = false;
		const child = defineAddon({
			id: 'child',
			options: defineAddonOptions().build(),
			setup: ({ runsAfter }) => runsAfter('dep'),
			run: () => {
				ran = true;
			}
		});
		const workspace = await createWorkspace({ cwd: makeWorkspace() });
		const addons = [loaded(dep), loaded(child)];
		const { status } = await applyAddons({
			loadedAddons: addons,
			workspace,
			setupResults: await setupAddons(addons, workspace),
			options: { dep: {}, child: {} }
		});
		expect(status.child).toBe('success');
		expect(ran).toBe(true);
	});
});

describe('locked multiselect options', () => {
	function lockedAddon() {
		let received: string[] | undefined;
		const addon = defineAddon({
			id: 'locked',
			options: defineAddonOptions()
				.add('plugins', {
					type: 'multiselect',
					question: 'Which plugins?',
					options: [
						{ value: 'always', label: 'always', disabled: true },
						{ value: 'oxc', label: 'oxc' }
					],
					default: ['always'],
					required: false
				})
				.build(),
			run: ({ options }) => {
				received = options.plugins;
			}
		});
		return { addon, value: () => received };
	}

	it('merges disabled options into explicitly provided values', async () => {
		const { addon, value } = lockedAddon();
		const workspace = await createWorkspace({ cwd: makeWorkspace() });
		const addons = [loaded(addon)];
		await applyAddons({
			loadedAddons: addons,
			workspace,
			setupResults: await setupAddons(addons, workspace, { locked: { plugins: ['oxc'] } }),
			options: { locked: { plugins: ['oxc'] } }
		});
		expect(value()).toEqual(['oxc', 'always']);
	});

	it('keeps provided values without disabled options unchanged', () => {
		const addon = defineAddon({
			id: 'plain',
			options: defineAddonOptions()
				.add('plugins', {
					type: 'multiselect',
					question: 'Which plugins?',
					options: [{ value: 'oxc', label: 'oxc' }],
					default: [],
					required: false
				})
				.build(),
			run: () => {}
		});
		expect(withOptionDefaults(loaded(addon).addon, { plugins: ['oxc'] })).toEqual({
			plugins: ['oxc']
		});
	});

	it('does not force display-only disabled options into provided values', () => {
		const addon = defineAddon({
			id: 'display-only',
			options: defineAddonOptions()
				.add('plugins', {
					type: 'multiselect',
					question: 'Which plugins?',
					options: [
						{ value: 'unavailable', label: 'unavailable', disabled: true },
						{ value: 'oxc', label: 'oxc' }
					],
					default: [],
					required: false
				})
				.build(),
			run: () => {}
		});
		expect(withOptionDefaults(loaded(addon).addon, { plugins: ['oxc'] })).toEqual({
			plugins: ['oxc']
		});
	});

	it("leaves values 'undefined' when their 'condition' fails", () => {
		const addon = defineAddon({
			id: 'conditioned',
			options: defineAddonOptions()
				.add('plugins', {
					type: 'multiselect',
					question: 'Which plugins?',
					options: [{ value: 'always', label: 'always', disabled: true }],
					default: ['always'],
					required: false,
					condition: () => false
				})
				.build(),
			run: () => {}
		});
		expect(withOptionDefaults(loaded(addon).addon, {}).plugins).toBeUndefined();
	});

	it("keeps provided values untouched when their 'condition' fails", () => {
		const addon = defineAddon({
			id: 'conditioned',
			options: defineAddonOptions()
				.add('plugins', {
					type: 'multiselect',
					question: 'Which plugins?',
					options: [{ value: 'always', label: 'always', disabled: true }],
					default: ['always'],
					required: false,
					condition: () => false
				})
				.build(),
			run: () => {}
		});
		// matches the interactive path, where a failed condition skips the question entirely
		expect(withOptionDefaults(loaded(addon).addon, { plugins: [] })).toEqual({ plugins: [] });
	});
});

describe('sv.removeFile', () => {
	it('removes files that match the file filter', async () => {
		const cwd = makeWorkspace();
		fs.writeFileSync(path.join(cwd, 'remove.txt'), 'remove me');
		const workspace = await createWorkspace({ cwd });
		const { sv, finalize } = prepareSvApi(workspace, { filesFilter: '**/*.txt' });

		sv.removeFile('remove.txt');

		expect(fs.existsSync(path.join(cwd, 'remove.txt'))).toBe(false);
		expect((await finalize()).unmodifiedFiles).toEqual(new Set());
	});

	it('preserves and reports files that do not match the file filter', async () => {
		const cwd = makeWorkspace();
		fs.writeFileSync(path.join(cwd, 'keep.js'), 'keep me');
		const workspace = await createWorkspace({ cwd });
		const { sv, finalize } = prepareSvApi(workspace, { filesFilter: '**/*.txt' });

		sv.removeFile('keep.js');

		expect(fs.readFileSync(path.join(cwd, 'keep.js'), 'utf8')).toBe('keep me');
		expect((await finalize()).unmodifiedFiles).toEqual(new Set(['keep.js']));
	});
});
