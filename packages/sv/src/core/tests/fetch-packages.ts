import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { buffer } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { packTar } from 'modern-tar/fs';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { isSymlinkPermissionError } from '../common.ts';
import { downloadPackage, hasSvExport, importAddonCode, verifyPackage } from '../fetch-packages.ts';

// add-ons are imported by bare specifier, so fixtures have to live where `sv` resolves from
const NODE_MODULES = fileURLToPath(new URL('../../../node_modules', import.meta.url));
const PREFIX = 'sv-fixture-addon-';

type Fixture = { exports?: unknown; main?: string; files: Record<string, string> };

let counter = 0;
function writeFixture(fixture: Fixture): string {
	const name = `${PREFIX}${counter++}`;
	const dir = path.join(NODE_MODULES, name);

	for (const [file, contents] of Object.entries(fixture.files)) {
		const filePath = path.join(dir, file);
		fs.mkdirSync(path.dirname(filePath), { recursive: true });
		fs.writeFileSync(filePath, contents);
	}

	const pkg: Record<string, unknown> = { name, version: '1.0.0', type: 'module' };
	if (fixture.exports !== undefined) pkg.exports = fixture.exports;
	if (fixture.main !== undefined) pkg.main = fixture.main;
	fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg));

	return name;
}

afterAll(() => {
	for (const entry of fs.readdirSync(NODE_MODULES)) {
		if (entry.startsWith(PREFIX)) {
			fs.rmSync(path.join(NODE_MODULES, entry), { recursive: true, force: true });
		}
	}
});

const ADDON = `export default { id: 'fixture', shortDescription: 'x', homepage: '', options: {}, run: () => {} }`;

describe('hasSvExport', () => {
	it('detects a mapped ./sv entry', () => {
		expect(hasSvExport({ '.': './a.mjs', './sv': './sv.mjs' })).toBe(true);
	});
	it('ignores packages without a ./sv entry', () => {
		expect(hasSvExport({ '.': './a.mjs' })).toBe(false);
	});
	it('does not throw on the string form', () => {
		expect(hasSvExport('./dist/index.mjs')).toBe(false);
	});
	it('does not throw on the array form', () => {
		expect(hasSvExport(['./dist/index.mjs'])).toBe(false);
	});
	it('does not throw when exports is absent', () => {
		expect(hasSvExport(undefined)).toBe(false);
	});
});

describe('importAddonCode', () => {
	it('loads a package whose exports field is a bare string', async () => {
		const name = writeFixture({
			exports: './dist/index.mjs',
			files: { 'dist/index.mjs': ADDON }
		});
		await expect(importAddonCode(name, '1.0.0', './dist/index.mjs')).resolves.toMatchObject({
			id: 'fixture'
		});
	});

	it('loads a package that only declares main', async () => {
		const name = writeFixture({ main: './dist/index.mjs', files: { 'dist/index.mjs': ADDON } });
		await expect(importAddonCode(name, '1.0.0', undefined)).resolves.toMatchObject({
			id: 'fixture'
		});
	});

	it('loads a package whose exports only declares conditions', async () => {
		const exports = { import: './dist/index.mjs', default: './dist/index.mjs' };
		const name = writeFixture({ exports, files: { 'dist/index.mjs': ADDON } });
		await expect(importAddonCode(name, '1.0.0', exports)).resolves.toMatchObject({
			id: 'fixture'
		});
	});

	it('prefers ./sv over the default entry', async () => {
		const exports = { '.': './dist/main.mjs', './sv': './dist/sv.mjs' };
		const name = writeFixture({
			exports,
			files: {
				'dist/main.mjs': `export default { id: 'main' }`,
				'dist/sv.mjs': `export default { id: 'sv' }`
			}
		});
		await expect(importAddonCode(name, '1.0.0', exports)).resolves.toMatchObject({ id: 'sv' });
	});

	it('falls back to the default entry when ./sv is missing from the tarball', async () => {
		const exports = { '.': './dist/main.mjs', './sv': './dist/gone.mjs' };
		const name = writeFixture({ exports, files: { 'dist/main.mjs': ADDON } });
		await expect(importAddonCode(name, '1.0.0', exports)).resolves.toMatchObject({
			id: 'fixture'
		});
	});

	it('reports unbundled dependencies for an ESM entry', async () => {
		const exports = { '.': './dist/index.mjs' };
		const name = writeFixture({
			exports,
			files: { 'dist/index.mjs': `import 'sv-fixture-absent-dep';\n${ADDON}` }
		});
		await expect(importAddonCode(name, '1.0.0', exports)).rejects.toThrow(
			/dependencies that are not bundled/
		);
	});

	it('reports unbundled dependencies for a CJS entry', async () => {
		const exports = { '.': './dist/index.cjs' };
		const name = writeFixture({
			exports,
			files: { 'dist/index.cjs': `require('sv-fixture-absent-dep');\nmodule.exports = {}` }
		});
		await expect(importAddonCode(name, '1.0.0', exports)).rejects.toThrow(
			/dependencies that are not bundled/
		);
	});

	it('names the missing module rather than swallowing it', async () => {
		const exports = { '.': './dist/index.mjs' };
		const name = writeFixture({
			exports,
			files: { 'dist/index.mjs': `import 'sv-fixture-absent-dep';\n${ADDON}` }
		});
		await expect(importAddonCode(name, '1.0.0', exports)).rejects.toThrow(/sv-fixture-absent-dep/);
	});

	it('says so when the entry has no default export', async () => {
		const exports = { '.': './dist/index.mjs' };
		const name = writeFixture({
			exports,
			files: { 'dist/index.mjs': `export const addon = {}` }
		});
		await expect(importAddonCode(name, '1.0.0', exports)).rejects.toThrow(/no default export/);
	});

	it('never renders an empty bullet', async () => {
		const exports = { '.': './dist/index.mjs' };
		const name = writeFixture({
			exports,
			files: { 'dist/index.mjs': `export const addon = {}` }
		});
		await expect(importAddonCode(name, '1.0.0', exports)).rejects.toThrow(
			expect.objectContaining({ message: expect.not.stringMatching(/-\s*\n/) })
		);
	});
});

describe('downloadPackage', () => {
	it('replaces a stale `file:` symlink instead of writing through it', async (ctx) => {
		const name = `${PREFIX}${counter++}`;
		const localDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-addon-local-'));
		const marker = path.join(localDir, 'local-only.txt');
		fs.writeFileSync(marker, 'do not clobber me');
		// simulate the symlink left behind by a previous `sv add file:...`
		try {
			fs.symlinkSync(localDir, path.join(NODE_MODULES, name), 'dir');
		} catch (error) {
			if (!isSymlinkPermissionError(error)) throw error;

			if (process.env.CI) {
				throw new Error('Directory symlink creation failed in CI', { cause: error });
			}

			// skipped for local runs
			fs.rmSync(localDir, { recursive: true, force: true });
			ctx.skip();
		}

		const pkgJson = JSON.stringify({
			name,
			version: '2.0.0',
			type: 'module',
			exports: './index.mjs'
		});
		const tarball = await buffer(
			packTar([
				{ type: 'content', content: pkgJson, target: 'package/package.json' },
				{ type: 'content', content: ADDON, target: 'package/index.mjs' }
			])
		);
		vi.stubGlobal('fetch', () => Promise.resolve(new Response(gzipSync(tarball))));

		try {
			const details = await downloadPackage({
				pkg: { name, version: '2.0.0', dist: { tarball: `https://registry.test/${name}` } }
			});
			expect(details).toMatchObject({ id: 'fixture' });
			// the symlink must have been replaced by the extracted package, not followed into `localDir`
			expect(fs.lstatSync(path.join(NODE_MODULES, name)).isSymbolicLink()).toBe(false);
			expect(fs.readFileSync(marker, 'utf8')).toBe('do not clobber me');
		} finally {
			vi.unstubAllGlobals();
			fs.rmSync(localDir, { recursive: true, force: true });
		}
	});
});

describe('verifyPackage', () => {
	const addon = (peerDependencies: Record<string, string>) =>
		({ name: 'x', version: '1.0.0', peerDependencies }) as const;

	it('accepts an unbundled sv-utils on the same major', () => {
		expect(
			verifyPackage(addon({ sv: '^1.0.0', '@sveltejs/sv-utils': '^1.0.0' }), 'x', '1.1.1')
		).toBe(undefined);
	});
	it('warns with a rerun command when sv-utils majors differ', () => {
		const warning = verifyPackage(
			addon({ sv: '^1.0.0', '@sveltejs/sv-utils': '^1.0.0' }),
			'x',
			'2.0.0'
		);
		expect(warning).toContain('@sveltejs/sv-utils@2.0.0');
		expect(warning).toContain('npx sv@1.0.0 add x');
	});
	it('skips the sv-utils check when sv runs from the workspace', () => {
		expect(
			verifyPackage(addon({ sv: '^1.0.0', '@sveltejs/sv-utils': '^0.1.0' }), 'x', 'workspace:*')
		).toBe(undefined);
	});
	it('ignores sv-utils when the add-on bundles it', () => {
		expect(verifyPackage(addon({ sv: '^1.0.0' }), 'x', '2.0.0')).toBe(undefined);
	});
});
