import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { parse } from '@sveltejs/sv-utils';
import * as find from 'empathic/find';
import { exec } from 'tinyexec';
import { beforeAll, describe, expect, it } from 'vitest';

/** Matches `sv@1.2.3`, `sv@0.0.0-next.0`, `sv@1.0.0-rc.1+build.5`. */
const SV_VERSION_REGEX = /sv@\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?/g;
const ADAPTER_HINT =
	'To deploy your app, you may need to install an [adapter](https://svelte.dev/docs/kit/adapters) for your target environment.';

const ROOT = path.dirname(find.up('pnpm-workspace.yaml', { cwd: import.meta.dirname })!);
const SV_BIN_PATH = path.resolve(ROOT, 'packages', 'sv', 'dist', 'bin.mjs');
const TEST_DIR = path.resolve(ROOT, 'packages', 'sv', '.test-output', 'cli');

beforeAll(() => {
	if (fs.existsSync(TEST_DIR)) {
		fs.rmSync(TEST_DIR, { force: true, recursive: true });
	}
});

describe('cli', () => {
	const testCases = [
		{ projectName: 'create-only', args: ['--no-add-ons'] },
		{
			projectName: 'create-adapter-auto',
			args: ['--add', 'sveltekit-adapter=adapter:auto'],
			snapshot: false
		},
		{
			projectName: 'create-with-all-addons',
			args: [
				'--add',
				'prettier',
				'eslint',
				'vitest=usages:unit,component',
				'playwright=demo:yes',
				'tailwindcss=plugins:typography,forms',
				'devtools=plugins:vitest,rolldown,vite',
				'sveltekit-adapter=adapter:node',
				'drizzle=database:sqlite+sqlite:libsql',
				'better-auth=demo:password,github',
				'mdsvex=plugins:none',
				'paraglide=languageTags:en,es+demo:yes',
				'ai-tools=ide:claude-code,cursor,gemini,opencode,vscode,other+delivery:tools+tools:mcp,svelte-code-writer,svelte-core-bestpractices,svelte-file-editor+mcpSetup:local+agentsMd:yes+optInSkills:none'
				// 'storybook' // No storybook addon during tests!
			]
		},
		{
			projectName: 'create-experimental',
			args: [
				'--add',
				'sveltekit-adapter=adapter:cloudflare+cfTarget:workers',
				'drizzle=database:sqlite+sqlite:libsql',
				'better-auth=demo:password,github',
				'experimental=features:remoteFunctions'
			]
		},
		{
			projectName: '@my-org/sv',
			template: 'addon',
			args: ['--addon-name', '@my-org/sv']
		}
	];

	it.for(testCases)(
		'should create a new project with name $projectName',
		{ timeout: 240_000 },
		async (testCase) => {
			const {
				projectName,
				args,
				template = 'minimal',
				snapshot = true
			} = testCase as {
				projectName: string;
				args: string[];
				template?: string;
				snapshot?: boolean;
			};

			const projectPath = path.relative(ROOT, path.resolve(TEST_DIR, projectName));

			const allArgs = [
				SV_BIN_PATH,
				'create',
				projectPath,
				'--template',
				template,
				...(template === 'addon' ? [] : ['--types', 'ts']),
				'--no-install',
				...args
			];

			/**
			 * Same as `exec`. but `cwd` defaults to `projectPath`
			 */
			const run = (...params: Parameters<typeof exec>) => {
				const [command, args, options = {}] = params;
				options.nodeOptions ??= {};
				options.nodeOptions.cwd ??= projectPath;
				return exec(command, args, options);
			};

			// useful for debugging
			// console.log(`command`, `node ${allArgs.join(' ')}`);
			const result = await exec('node', allArgs);

			// cli finished well
			expect(
				result.exitCode,
				`Error with cli:\n  cmd: node ${allArgs.join(' ')}\n  stdout: ${result.stdout}\n  stderr: ${result.stderr}`
			).toBe(0);
			// test output path exists
			expect(fs.existsSync(projectPath)).toBe(true);

			// package.json has a name
			const packageJsonPath = path.resolve(projectPath, 'package.json');
			const { data: packageJson } = parse.json(fs.readFileSync(packageJsonPath, 'utf-8'));
			expect(packageJson.name).toBe(projectName);

			const readme = fs.readFileSync(path.resolve(projectPath, 'README.md'), 'utf-8');
			if (projectName === 'create-with-all-addons' || projectName === 'create-experimental') {
				expect(readme).not.toContain(ADAPTER_HINT);
			} else if (projectName === 'create-only' || projectName === 'create-adapter-auto') {
				expect(readme).toContain(ADAPTER_HINT);
			}

			const snapPath = path.resolve(
				ROOT,
				'packages',
				'sv',
				'src',
				'cli',
				'tests',
				'snapshots',
				projectName
			);
			const relativeFiles = snapshot
				? (fs.readdirSync(projectPath, { recursive: true }) as string[])
				: [];

			// Files from ai-tools repo (skills, agents) change independently -
			// snapshot only file listings, not content
			const aiToolsFiles: Record<string, string[]> = {};
			const aiToolsPattern = /[\\/](skills|agents)[\\/]/;

			for (const relativeFile of relativeFiles) {
				if (!fs.statSync(path.resolve(projectPath, relativeFile)).isFile()) continue;
				if (['.svg', '.env'].some((ext) => relativeFile.endsWith(ext))) continue;

				const normalized = relativeFile.replace(/\\/g, '/');

				// Group ai-tools files by directory for manifest comparison
				if (aiToolsPattern.test(normalized)) {
					const match = normalized.match(/(.+\/(?:skills|agents))\/(.*)/);
					if (match) {
						const [, base, rest] = match;
						aiToolsFiles[base] ??= [];
						aiToolsFiles[base].push(rest);
					}
					continue;
				}

				let generated = fs.readFileSync(path.resolve(projectPath, relativeFile), 'utf-8');
				if (relativeFile === 'package.json') {
					const { data: generatedPackageJson } = parse.json(generated);
					// remove @types/node from generated package.json as we test on different node versions
					delete generatedPackageJson.devDependencies['@types/node'];
					// Normalize workspace package versions to avoid snapshot drift on version bumps
					for (const pkg of ['sv', '@sveltejs/sv-utils']) {
						if (generatedPackageJson.peerDependencies?.[pkg]) {
							generatedPackageJson.peerDependencies[pkg] = '^0.0.0';
						}
						if (generatedPackageJson.devDependencies?.[pkg]) {
							generatedPackageJson.devDependencies[pkg] = '^0.0.0';
						}
					}
					generated = JSON.stringify(generatedPackageJson, null, 3).replaceAll('   ', '\t');
				}

				generated = generated.replaceAll('\r\n', '\n'); // make it work on Windows too
				if (!generated.endsWith('\n')) generated += '\n'; // ensure trailing newline

				// Normalize sv version in README.md to avoid snapshot drift
				if (relativeFile === 'README.md') {
					generated = generated.replace(SV_VERSION_REGEX, 'sv@0.0.0');
				}

				// Normalize the cloudflare adapter's `compatibility_date` (set to today) to avoid daily drift
				if (relativeFile === 'wrangler.jsonc') {
					generated = generated.replace(
						/"compatibility_date": "\d{4}-\d{2}-\d{2}"/,
						'"compatibility_date": "2020-01-01"'
					);
				}

				await expect(generated).toMatchFileSnapshot(
					path.resolve(snapPath, relativeFile),
					`file "${relativeFile}" does not match snapshot`
				);
			}

			// Compare ai-tools file listings against sv-files-snapshots.md manifests
			for (const [dir, files] of Object.entries(aiToolsFiles)) {
				const manifest = files.sort().join('\n') + '\n';
				await expect(manifest).toMatchFileSnapshot(
					path.resolve(snapPath, dir, 'sv-files-snapshots.md'),
					`ai-tools manifest "${dir}" does not match snapshot`
				);
			}

			if (projectName === 'create-with-all-addons' && process.platform !== 'win32') {
				const installResult = await run('pnpm', ['install', '--no-frozen-lockfile']);
				expect(
					installResult.exitCode,
					`pnpm install failed:\n  stdout: ${installResult.stdout}\n  stderr: ${installResult.stderr}`
				).toBe(0);
				await run('pnpm', ['build']);
				await run('pnpm', ['auth:schema']);
				const check = await run('pnpm', ['check']);
				expect(
					check.exitCode,
					`svelte-check failed:\n  stdout: ${check.stdout}\n  stderr: ${check.stderr}`
				).toBe(0);
			}

			if (projectName === 'create-experimental') {
				const read = (p: string) => fs.readFileSync(path.resolve(projectPath, p), 'utf-8');
				const envFile = read('src/env.ts');
				expect(envFile).toContain('defineEnvVars');
				expect(envFile).toContain('DATABASE_URL');
				expect(read('src/lib/server/db/index.ts')).toContain("from '$app/env/private'");
				expect(read('src/lib/server/auth.ts')).toContain("from '$app/env/private'");
				expect(read('src/lib/server/db/index.ts')).not.toContain('$env/dynamic/private');
			}

			if (template === 'addon') {
				// replace sv and sv-utils versions in package.json for tests
				const packageJsonPath = path.resolve(projectPath, 'package.json');
				const { data: packageJson } = parse.json(fs.readFileSync(packageJsonPath, 'utf-8'));
				packageJson.peerDependencies['sv'] = 'file:../../../..';
				packageJson.devDependencies['sv'] = 'file:../../../..';
				packageJson.devDependencies['@sveltejs/sv-utils'] = 'file:../../../../../sv-utils';
				fs.writeFileSync(
					packageJsonPath,
					JSON.stringify(packageJson, null, 3).replaceAll('   ', '\t')
				);

				const cmds = [
					// list of cmds to test
					['i'],
					['run', 'demo-create'],
					['run', 'demo-add:ci'],
					['run', 'test']
				];
				for (const cmd of cmds) {
					// use npm here so the install doesn't walk up into the monorepo's
					// pnpm workspace and try to resolve packages from there
					const res = await run('npm', cmd, {
						nodeOptions: {
							env: {
								...process.env,
								// allow npm under a repo whose packageManager is pnpm
								COREPACK_ENABLE_STRICT: '0',
								// tsdown's optional `*` peers crash npm's arborist peer resolver
								// (`edgesOut` null); skip strict peer resolution for this install
								npm_config_legacy_peer_deps: 'true'
							}
						}
					});
					expect(
						res.exitCode,
						`Error addon test: '${cmd}' -> ${JSON.stringify(res, null, 2)}`
					).toBe(0);
				}
			}
		}
	);
});

describe('--package-manager', () => {
	// outside the monorepo: its own `pnpm-workspace.yaml` must not be found or edited
	const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sv-pm-'));

	it('create: uses the package manager without installing', { timeout: 60_000 }, async () => {
		const cwd = path.join(tmp(), 'app');
		const allArgs = [
			SV_BIN_PATH,
			'create',
			cwd,
			'--template',
			'minimal',
			'--types',
			'ts',
			'--no-add-ons',
			'--package-manager',
			'pnpm',
			'--no-install'
		];
		const result = await exec('node', allArgs);
		expect(result.exitCode, `${result.stdout}\n${result.stderr}`).toBe(0);

		expect(fs.readFileSync(path.join(cwd, 'pnpm-workspace.yaml'), 'utf-8')).toContain('esbuild');
		expect(fs.existsSync(path.join(cwd, 'node_modules'))).toBe(false);
		expect(fs.readFileSync(path.join(cwd, 'README.md'), 'utf-8')).toContain(
			'--package-manager pnpm --no-install'
		);
	});

	it('add: wins over the detected package manager', { timeout: 60_000 }, async () => {
		const cwd = tmp();
		const pkg = { name: 'app', private: true, devDependencies: { '@sveltejs/kit': '^2.0.0' } };
		fs.writeFileSync(path.join(cwd, 'package.json'), JSON.stringify(pkg));
		fs.writeFileSync(path.join(cwd, 'package-lock.json'), '{"lockfileVersion":3}');
		fs.writeFileSync(path.join(cwd, 'svelte.config.js'), 'export default { kit: {} };');
		fs.writeFileSync(
			path.join(cwd, 'vite.config.js'),
			"import { sveltekit } from '@sveltejs/kit/vite';\nexport default { plugins: [sveltekit()] };"
		);

		const allArgs = [
			SV_BIN_PATH,
			'add',
			'enhanced-img',
			'--cwd',
			cwd,
			'--package-manager',
			'pnpm',
			'--no-install',
			'--no-git-check'
		];
		const result = await exec('node', allArgs);
		expect(result.exitCode, `${result.stdout}\n${result.stderr}`).toBe(0);

		// `sharp` is only allowed when the add-on itself sees pnpm
		expect(fs.readFileSync(path.join(cwd, 'pnpm-workspace.yaml'), 'utf-8')).toContain('sharp');
		expect(fs.existsSync(path.join(cwd, 'node_modules'))).toBe(false);
		expect(result.stdout).toContain('--package-manager pnpm --no-install');
	});

	it.each([
		{ vite: '^8.0.0', esbuild: false },
		{ vite: '^7.0.0', esbuild: true }
	])(
		'add: pnpm allowBuilds esbuild is $esbuild with vite $vite',
		{ timeout: 60_000 },
		async (t) => {
			const cwd = tmp();
			const pkg = {
				name: 'app',
				private: true,
				devDependencies: { '@sveltejs/kit': '^2.0.0', vite: t.vite }
			};
			fs.writeFileSync(path.join(cwd, 'package.json'), JSON.stringify(pkg));
			fs.writeFileSync(path.join(cwd, 'svelte.config.js'), 'export default { kit: {} };');
			fs.writeFileSync(
				path.join(cwd, 'vite.config.js'),
				"import { sveltekit } from '@sveltejs/kit/vite';\nexport default { plugins: [sveltekit()] };"
			);

			const allArgs = [
				SV_BIN_PATH,
				'add',
				'prettier',
				'--cwd',
				cwd,
				'--package-manager',
				'pnpm',
				'--no-install',
				'--no-git-check'
			];
			const result = await exec('node', allArgs);
			expect(result.exitCode, `${result.stdout}\n${result.stderr}`).toBe(0);

			const workspaceFile = path.join(cwd, 'pnpm-workspace.yaml');
			const content = fs.existsSync(workspaceFile) ? fs.readFileSync(workspaceFile, 'utf-8') : '';
			expect(content.includes('esbuild')).toBe(t.esbuild);
		}
	);

	it('errors when --install <pm> and --package-manager differ', async () => {
		const allArgs = [SV_BIN_PATH, 'create', '--install', 'pnpm', '--package-manager', 'npm'];
		const result = await exec('node', allArgs);
		expect(result.exitCode).toBe(1);
		expect(result.stdout).toContain('cannot be used together');
	});
});
