import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createWorkspace } from '../workspace.ts';

const testDirectories: string[] = [];

afterEach(() => {
	for (const directory of testDirectories.splice(0)) {
		fs.rmSync(directory, { recursive: true, force: true });
	}
});

function makeKitWorkspace(svelteConfig: string) {
	const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-workspace-'));
	testDirectories.push(cwd);
	fs.writeFileSync(
		path.join(cwd, 'package.json'),
		'{"name":"t","private":true,"devDependencies":{"@sveltejs/kit":"^2.0.0"}}'
	);
	fs.writeFileSync(path.join(cwd, 'svelte.config.js'), svelteConfig);
	return cwd;
}

describe('createWorkspace: kit directories', () => {
	it('reads `files` from the svelte config', async () => {
		const workspace = await createWorkspace({
			cwd: makeKitWorkspace(
				"export default { kit: { files: { lib: 'app/lib', routes: 'app/routes' } } };"
			)
		});
		expect(workspace.directory).toMatchObject({ lib: 'app/lib', kitRoutes: 'app/routes' });
	});

	it.each([
		{ shape: '`kit` is a variable', config: 'const kit = {};\nexport default { kit };' },
		{
			shape: '`files` is a variable',
			config: 'const files = {};\nexport default { kit: { files } };'
		}
	])('falls back to the default directories when $shape', async ({ config }) => {
		const workspace = await createWorkspace({ cwd: makeKitWorkspace(config) });
		expect(workspace.directory).toMatchObject({ lib: 'src/lib', kitRoutes: 'src/routes' });
	});
});
