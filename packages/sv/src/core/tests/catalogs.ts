import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { defineAddon, defineAddonOptions } from '../config.ts';
import { add, prepareSvApi } from '../engine.ts';
import { createWorkspace } from '../workspace.ts';

const tmp: string[] = [];
afterEach(() => {
	for (const dir of tmp.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function project(files: Record<string, string>) {
	const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-catalogs-'));
	tmp.push(cwd);
	for (const [file, content] of Object.entries(files)) {
		fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
		fs.writeFileSync(path.join(cwd, file), content);
	}
	return { cwd, read: (file: string) => fs.readFileSync(path.join(cwd, file), 'utf8') };
}

const pnpm = 'pnpm-workspace.yaml';
const yaml = `catalog:
    svelte: ^5.59.0 # shared
    react: ^19.0.0

    vue: ^3.0.0
catalogs:
    tools:
        typescript: '~6.0.0'
`;
const pkg = JSON.stringify({
	dependencies: { svelte: 'catalog:' },
	devDependencies: { typescript: 'catalog:tools', unrelated: 'catalog:missing' }
});

it('resolves on demand and edits only the selected YAML scalars, preserving indentation and comments', async () => {
	const { cwd, read } = project({ 'package.json': pkg, [pnpm]: yaml });
	const workspace = await createWorkspace({ cwd });
	expect(workspace.dependencyVersion('svelte')).toBe('5.59.0');
	expect(workspace.dependencyVersion('typescript')).toBe('6.0.0');
	expect(() => workspace.dependencyVersion('unrelated')).toThrow('Cannot resolve unrelated');
	const confirmCatalogUpdates = vi.fn(() => Promise.resolve(true));
	const { sv, finalize } = prepareSvApi(workspace, { confirmCatalogUpdates });
	sv.dependency('svelte', '^5.60.0');
	sv.devDependency('typescript', '^7.1.0');
	expect(read(pnpm)).toBe(yaml);
	const result = await finalize();
	expect(confirmCatalogUpdates).toHaveBeenCalledExactlyOnceWith({
		file: pnpm,
		changes: ['svelte (catalog:): ^5.59.0 → ^5.60.0', 'typescript (catalog:tools): ~6.0.0 → ^7.1.0']
	});
	expect(result.modifiedFiles).toEqual(new Set([pnpm]));
	expect(result.installNeeded).toBe(true);
	expect(read('package.json')).toBe(pkg);
	expect(read(pnpm)).toBe(yaml.replace('5.59.0', '5.60.0').replace('~6.0.0', '^7.1.0'));
	expect((await createWorkspace({ cwd })).dependencyVersion('svelte')).toBe('5.60.0');
});

it('keeps a production catalog reference for a compatible dev dependency request', async () => {
	const { cwd, read } = project({ 'package.json': pkg, [pnpm]: yaml });
	const { sv, finalize } = prepareSvApi(await createWorkspace({ cwd }));
	sv.devDependency('svelte', '^5.50.0');
	expect((await finalize()).installNeeded).toBe(false);
	expect(read('package.json')).toBe(pkg);
	expect(read(pnpm)).toBe(yaml);
});

it('promotes a compatible dev catalog reference when required at runtime', async () => {
	const { cwd, read } = project({ 'package.json': pkg, [pnpm]: yaml });
	const { sv, finalize } = prepareSvApi(await createWorkspace({ cwd }));
	sv.dependency('typescript', '^6.0.0');
	expect((await finalize()).installNeeded).toBe(true);
	expect(JSON.parse(read('package.json'))).toEqual({
		dependencies: { svelte: 'catalog:', typescript: 'catalog:tools' },
		devDependencies: { unrelated: 'catalog:missing' }
	});
	expect(read(pnpm)).toBe(yaml);
});

it('keeps requests for catalog references local, including on repeat runs', async () => {
	const { cwd, read } = project({
		'package.json': '{}',
		[pnpm]: yaml + '        svelte: ^5.50.0\n'
	});
	const confirmCatalogUpdates = vi.fn(() => true);
	for (const [reference, changed] of [
		['catalog:', true],
		['catalog:', false],
		['catalog:tools', true]
	] as const) {
		const { sv, finalize } = prepareSvApi(await createWorkspace({ cwd }), {
			confirmCatalogUpdates
		});
		if (reference === 'catalog:tools') sv.devDependency('svelte', '^5.60.0');
		sv.devDependency('svelte', reference);
		expect((await finalize()).installNeeded).toBe(changed);
		expect(JSON.parse(read('package.json')).devDependencies.svelte).toBe(reference);
	}
	expect(confirmCatalogUpdates).not.toHaveBeenCalled();
});

it('compares workspace ranges without replacing local links with registry versions', async () => {
	const source = 'catalog:\n  svelte: workspace:^5.59.0\n';
	const { cwd, read } = project({ 'package.json': pkg, [pnpm]: source });
	const workspace = await createWorkspace({ cwd });
	const compatible = prepareSvApi(workspace);
	compatible.sv.dependency('svelte', '^5.50.0');
	compatible.sv.dependency('svelte', 'workspace:^5.50.0');
	expect((await compatible.finalize()).installNeeded).toBe(false);
	for (const options of [{}, { confirmCatalogUpdates: () => true }]) {
		const upgrade = prepareSvApi(workspace, options);
		upgrade.sv.dependency('svelte', '^5.60.0');
		await expect(upgrade.finalize()).rejects.toThrow('workspace:');
	}
	expect(read('package.json')).toBe(pkg);
	expect(read(pnpm)).toBe(source);
});

it.each(['explicit', 'lockfile'])('respects a nested npm workspace (%s)', async (selection) => {
	const { cwd } = project({
		'package.json': JSON.stringify({ devDependencies: { '@sveltejs/kit': '^3.0.0' } }),
		[pnpm]: 'packages: [packages/*]\n',
		'app/package.json': JSON.stringify({
			workspaces: ['plugins/*'],
			devDependencies: { svelte: '5.54.0' }
		}),
		...(selection === 'lockfile' && { 'app/package-lock.json': '{"lockfileVersion":3}' })
	});
	const workspace = await createWorkspace({
		cwd: path.join(cwd, 'app'),
		packageManager: selection === 'explicit' ? 'npm' : undefined
	});
	expect(workspace.packageManager).toBe('npm');
	expect(workspace.isKit).toBe(false);
	expect(workspace.dependencyVersion('@sveltejs/kit')).toBeUndefined();
	expect(workspace.dependencyVersion('svelte')).toBe('5.54.0');
});

it('detects a pnpm workspace for programmatic add without an explicit manager', async () => {
	const { cwd, read } = project({
		[pnpm]: 'packages: [app]\n' + yaml,
		'app/package.json': JSON.stringify({
			workspaces: ['plugins/*'],
			dependencies: { svelte: 'catalog:' }
		})
	});
	const example = defineAddon({
		id: 'example',
		options: defineAddonOptions().build(),
		run: ({ dependencyVersion, sv }) => {
			expect(dependencyVersion('svelte')).toBe('5.59.0');
			sv.dependency('svelte', '^5.60.0');
		}
	});
	await add({
		cwd: path.join(cwd, 'app'),
		addons: { example },
		options: { example: {} },
		updateCatalogs: true
	});
	expect(read(pnpm)).toContain('svelte: ^5.60.0');
});

it('finds the pnpm catalog above a member with its own workspaces field', async () => {
	const { cwd, read } = project({
		'package.json': JSON.stringify({
			packageManager: 'pnpm@11.28.3',
			devDependencies: { typescript: 'catalog:tools' }
		}),
		'app/package.json': JSON.stringify({
			workspaces: ['plugins/*'],
			dependencies: { svelte: 'catalog:' }
		}),
		[pnpm]: yaml
	});
	const workspace = await createWorkspace({ cwd: path.join(cwd, 'app') });
	expect(workspace.dependencyVersion('svelte')).toBe('5.59.0');
	expect(workspace.dependencyVersion('typescript')).toBe('6.0.0');
	const { sv, finalize } = prepareSvApi(workspace, { confirmCatalogUpdates: () => true });
	sv.dependency('svelte', '^5.60.0');
	await finalize();
	expect(read(pnpm)).toBe(yaml.replace('5.59.0', '5.60.0'));
});

it('prefers Yarn over a stale pnpm config for both lookup and writes', async () => {
	const yarn = '.yarnrc.yml';
	const { cwd, read } = project({
		'package.json': JSON.stringify({ packageManager: 'yarn@4.10.0', workspaces: ['app'] }),
		'app/package.json': pkg,
		[pnpm]: yaml,
		[yarn]: 'catalog:\n  svelte: ^5.58.0\n'
	});
	const workspace = await createWorkspace({ cwd: path.join(cwd, 'app') });
	expect(workspace.dependencyVersion('svelte')).toBe('5.58.0');
	const { sv, finalize } = prepareSvApi(workspace, { confirmCatalogUpdates: () => true });
	sv.devDependency('svelte', '^5.60.0');
	await finalize();
	expect(read(yarn)).toBe('catalog:\n  svelte: ^5.60.0\n');
	expect(read(pnpm)).toBe(yaml);
	expect(read('app/package.json')).toBe(pkg);
});

it('updates a Bun workspace via the programmatic add API despite an unrelated Yarn config', async () => {
	const { cwd, read } = project({
		'package.json': JSON.stringify({
			packageManager: 'bun@1.3.0',
			workspaces: { packages: ['app'], catalog: { svelte: '^5.59.0' } }
		}),
		'app/package.json': pkg,
		'.yarnrc.yml': 'nodeLinker: node-modules\n'
	});
	const addon = defineAddon({
		id: 'example',
		options: defineAddonOptions().build(),
		run: ({ sv, dependencyVersion }) => {
			expect(dependencyVersion('svelte')).toBe('5.59.0');
			sv.dependency('svelte', '^5.60.0');
		}
	});
	const options = {
		cwd: path.join(cwd, 'app'),
		addons: { example: addon },
		options: { example: {} }
	};
	expect((await add({ ...options, updateCatalogs: true })).installNeeded).toBe(true);
	expect(JSON.parse(read('package.json')).workspaces.catalog.svelte).toBe('^5.60.0');
	expect(read('app/package.json')).toBe(pkg);
});

it.each([{}, { updateCatalogs: false }])(
	'inlines only outdated references locally with add(%j)',
	async (options) => {
		const { cwd, read } = project({ 'package.json': pkg, [pnpm]: yaml });
		const example = defineAddon({
			id: 'example',
			options: defineAddonOptions().build(),
			run: ({ sv }) => {
				// The existing reference belongs in dependencies, even for a devDependency request.
				sv.devDependency('svelte', '^5.60.0');
				sv.devDependency('typescript', '^6.0.0');
			}
		});
		const args = { cwd, addons: { example }, options: { example: {} }, ...options };
		const result = await add(args);
		expect(result.installNeeded).toBe(true);
		expect(result.filesToFormat).toEqual(['package.json']);
		expect(read(pnpm)).toBe(yaml);
		expect(JSON.parse(read('package.json'))).toEqual({
			dependencies: { svelte: '^5.60.0' },
			devDependencies: { typescript: 'catalog:tools', unrelated: 'catalog:missing' }
		});
	}
);

it('does not write queued package or catalog edits when declined', async () => {
	const { cwd, read } = project({ 'package.json': pkg, [pnpm]: yaml });
	const { sv, finalize } = prepareSvApi(await createWorkspace({ cwd }), {
		confirmCatalogUpdates: () => false
	});
	sv.devDependency('vite', '^8.0.0');
	sv.dependency('svelte', '^5.60.0');
	await expect(finalize()).rejects.toThrow('cancelled');
	expect(read('package.json')).toBe(pkg);
	expect(read(pnpm)).toBe(yaml);
});

it('does not overwrite concurrent changes during confirmation', async () => {
	const { cwd, read } = project({ 'package.json': pkg, [pnpm]: yaml });
	const { sv, finalize } = prepareSvApi(await createWorkspace({ cwd }), {
		confirmCatalogUpdates: () => {
			fs.appendFileSync(path.join(cwd, pnpm), '# new\n');
			return true;
		}
	});
	sv.devDependency('vite', '^8.0.0');
	sv.dependency('svelte', '^5.60.0');
	await expect(finalize()).rejects.toThrow('changed during confirmation');
	expect(read('package.json')).toBe(pkg);
	expect(read(pnpm)).toBe(yaml + '# new\n');
});

it('preserves the following entry when updating a block scalar', async () => {
	const source = 'catalog:\n  svelte: >-\n    ^5.59.0\n  vue: ^3.0.0\n';
	const { cwd, read } = project({ 'package.json': pkg, [pnpm]: source });
	const { sv, finalize } = prepareSvApi(await createWorkspace({ cwd }), {
		confirmCatalogUpdates: () => true
	});
	sv.dependency('svelte', '^5.60.0');
	await finalize();
	expect(read(pnpm)).toBe('catalog:\n  svelte: ^5.60.0\n  vue: ^3.0.0\n');
});

it('reads aliases but refuses to rewrite shared YAML anchors', async () => {
	const source = 'catalog: &shared\n  svelte: ^5.59.0\ncatalogs:\n  stable: *shared\n';
	const { cwd, read } = project({
		'package.json': JSON.stringify({ dependencies: { svelte: 'catalog:stable' } }),
		[pnpm]: source
	});
	const workspace = await createWorkspace({ cwd });
	expect(workspace.dependencyVersion('svelte')).toBe('5.59.0');
	const { sv, finalize } = prepareSvApi(workspace, { confirmCatalogUpdates: () => true });
	sv.dependency('svelte', '^5.60.0');
	await expect(finalize()).rejects.toThrow('YAML anchor');
	expect(read(pnpm)).toBe(source);
});
