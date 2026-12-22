import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { parse } from '@sveltejs/sv-utils';
import * as find from 'empathic/find';
import { exec } from 'tinyexec';
import { beforeAll, describe, expect, it } from 'vitest';
import { shouldUseTsgo } from '../check.ts';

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
				'sveltekit-adapter=adapter:cloudflare',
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
					generated = JSON.stringify(generatedPackageJson, null, 3).replaceAll('   ', '\t') + '\n';
				}

				generated = generated.replaceAll('\r\n', '\n'); // make it work on Windows too

				// Normalize sv version in README.md to avoid snapshot drift
				if (relativeFile === 'README.md') {
					generated = generated.replace(SV_VERSION_REGEX, 'sv@0.0.0');
				}

				// Normalize the cloudflare `compatibilityDate` (set to today) to avoid daily drift
				if (relativeFile === 'cloudflare.config.ts') {
					generated = generated.replace(
						/compatibilityDate: '\d{4}-\d{2}-\d{2}'/,
						"compatibilityDate: '2020-01-01'"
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

	it('errors when --install <pm> and --package-manager differ', async () => {
		const allArgs = [SV_BIN_PATH, 'create', '--install', 'pnpm', '--package-manager', 'npm'];
		const result = await exec('node', allArgs);
		expect(result.exitCode).toBe(1);
		expect(result.stdout).toContain('cannot be used together');
	});
});

// Starting the CLI twice can exceed Vitest's 5s default on Windows runners.
const stdinOptions = process.platform === 'win32' ? { timeout: 15_000 } : {};

describe('non-interactive stdin', stdinOptions, () => {
	// `stdio: ['ignore', ...]` closes stdin: prompts can never be answered
	const runClosedStdin = (args: string[], cwd?: string) =>
		exec('node', [SV_BIN_PATH, ...args], {
			nodeOptions: { cwd, stdio: ['ignore', 'pipe', 'pipe'] }
		});

	it('upgrades inherited dependencies locally for a Kit app using only the Vite plugin', async ({
		onTestFinished
	}) => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-kit-peers-'));
		onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));
		const cwd = path.join(root, 'app');
		fs.mkdirSync(cwd);
		const workspace = path.join(root, 'pnpm-workspace.yaml');
		const yaml = `packages: [app]
catalog:
  '@sveltejs/adapter-node': 5.5.2
  '@sveltejs/adapter-cloudflare': ^10.0.0
`;
		fs.writeFileSync(workspace, yaml);
		fs.writeFileSync(
			path.join(root, 'package.json'),
			JSON.stringify({
				devDependencies: {
					vite: '6.0.0',
					svelte: '5.20.0',
					typescript: '5.0.0',
					'@sveltejs/kit': '^2.0.0',
					'@sveltejs/adapter-node': 'catalog:',
					'@sveltejs/package': '2.5.8',
					'svelte-check': '3.0.0'
				}
			})
		);
		const manifest = path.join(cwd, 'package.json');
		fs.writeFileSync(
			manifest,
			JSON.stringify({ devDependencies: { '@sveltejs/adapter-cloudflare': 'catalog:' } })
		);
		fs.writeFileSync(
			path.join(cwd, 'vite.config.js'),
			"import { sveltekit } from '@sveltejs/kit/vite'; export default { plugins: [sveltekit()] };"
		);
		const result = await runClosedStdin(
			[
				'migrate',
				'sveltekit-3',
				'--no-git-check',
				'--confirm',
				'--update-catalogs',
				'--no-install',
				'--tasks',
				'imports'
			],
			cwd
		);
		expect(result.exitCode, result.stdout + result.stderr).toBe(0);
		expect(fs.readFileSync(workspace, 'utf8')).toBe(yaml);
		expect(JSON.parse(fs.readFileSync(manifest, 'utf8')).devDependencies).toEqual({
			'@sveltejs/kit': '^3.0.0',
			'@sveltejs/adapter-node': '^6.0.0',
			'@sveltejs/adapter-cloudflare': 'catalog:',
			'@sveltejs/package': '^3.0.0',
			'svelte-check': '^4.7.5',
			typescript: '^6.0.0',
			vite: '^8.4.0',
			svelte: '^5.57.2'
		});
	});

	it('checks a catalog-backed Svelte peer without updating it', async ({ onTestFinished }) => {
		const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-class-peer-'));
		onTestFinished(() => fs.rmSync(cwd, { recursive: true, force: true }));
		const manifest = path.join(cwd, 'package.json');
		const pkg = '{"peerDependencies":{"svelte":"catalog:ui"}}';
		const catalog = path.join(cwd, 'pnpm-workspace.yaml');
		const component = path.join(cwd, 'Widget.svelte');
		const source = '<div class:active={true}></div>';
		fs.writeFileSync(manifest, pkg);
		fs.writeFileSync(component, source);
		fs.writeFileSync(catalog, 'catalogs:\n  ui:\n    svelte: ^4.2.0\n');
		const args = ['migrate', 'class', '--no-git-check', '--confirm', '--no-install'];
		const blocked = await runClosedStdin(args, cwd);
		expect(blocked.exitCode).toBe(1);
		expect(blocked.stdout).toContain('svelte-5');
		expect(fs.readFileSync(component, 'utf8')).toBe(source);

		const compatible = 'catalogs:\n  ui:\n    svelte: ^5.16.3\n';
		fs.writeFileSync(catalog, compatible);
		const result = await runClosedStdin(args, cwd);
		expect(result.exitCode, result.stdout + result.stderr).toBe(0);
		expect(result.stdout).not.toContain('peerDependencies.svelte');
		expect(fs.readFileSync(component, 'utf8')).toContain('class={{ active: true }}');
		expect(fs.readFileSync(manifest, 'utf8')).toBe(pkg);
		expect(fs.readFileSync(catalog, 'utf8')).toBe(compatible);
	});

	it('leaves const tags intact until the Svelte catalog upgrade is confirmed', async ({
		onTestFinished
	}) => {
		const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-const-'));
		onTestFinished(() => fs.rmSync(cwd, { recursive: true, force: true }));
		fs.writeFileSync(path.join(cwd, 'package.json'), '{"devDependencies":{"svelte":"catalog:"}}');
		const catalog = path.join(cwd, 'pnpm-workspace.yaml');
		fs.writeFileSync(catalog, 'catalog:\n  svelte: 5.54.0\n');
		const component = path.join(cwd, 'App.svelte');
		const source = '<svelte:options runes />{#if true}{@const x = 1}{x}{/if}\n';
		fs.writeFileSync(component, source);
		const args = ['migrate', 'const', '--no-git-check', '--confirm', '--no-install'];
		const blocked = await runClosedStdin(args, cwd);
		expect(blocked.exitCode).toBe(1);
		expect(fs.readFileSync(component, 'utf8')).toBe(source);
		const retry = await runClosedStdin([...args, '--update-catalogs'], cwd);
		expect(retry.exitCode, retry.stdout + retry.stderr).toBe(0);
		expect(fs.readFileSync(component, 'utf8')).toContain('{const x = $derived(1)}');
		expect(fs.readFileSync(catalog, 'utf8')).toContain('svelte: ^5.56.0');
	});

	it.for(['dependencies', 'devDependencies'])(
		'aliases catalog TypeScript locally in %s for ESLint',
		async (section, { onTestFinished }) => {
			const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-eslint-'));
			onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));
			const cwd = path.join(root, 'app');
			fs.mkdirSync(cwd);
			const catalog = path.join(root, 'pnpm-workspace.yaml');
			const yaml = 'packages: [app]\ncatalogs:\n  tools:\n    typescript: ~7.1.2\n';
			fs.writeFileSync(catalog, yaml);
			fs.writeFileSync(path.join(cwd, 'tsconfig.json'), '{}');
			const manifest = path.join(cwd, 'package.json');
			fs.writeFileSync(
				manifest,
				JSON.stringify({
					[section]: { typescript: 'catalog:tools' },
					scripts: {
						check: 'npm exec svelte-check && npm exec -- svelte-check',
						custom: 'npm exec svelte-check -- --tsconfig custom.json',
						quiet: 'npm exec svelte-check --silent -- --watch && npm exec svelte-check -y',
						prefixed:
							'npm exec --silent -- svelte-check --tsconfig ./tsconfig.json && npm exec -y svelte-check',
						ci: 'npm exec svelte-check --loglevel=error --yes=false',
						workspace: 'npm exec --silent --workspace=other -- svelte-check',
						other: 'npm exec svelte-check --workspace=other -- --tsconfig ./tsconfig.json',
						svelte: 'svelte-check --no-tsconfig'
					}
				})
			);

			const result = await runClosedStdin(['add', 'eslint', '--no-git-check', '--no-install'], cwd);
			expect(result.exitCode, result.stdout + result.stderr).toBe(0);
			const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8'));
			expect(fs.readFileSync(catalog, 'utf8')).toBe(yaml);
			expect(pkg[section].typescript).toBe('npm:@typescript/typescript6@^6.0.2');
			expect(pkg[section]['@typescript/native']).toBe('npm:typescript@~7.1.2');
			expect(pkg.scripts.check).toBe(
				'npm exec -- svelte-check --tsgo && npm exec -- svelte-check --tsgo'
			);
			expect(pkg.scripts.custom).toBe('npm exec -- svelte-check --tsgo --tsconfig custom.json');
			expect(pkg.scripts.quiet).toBe(
				'npm exec --silent -- svelte-check --tsgo --watch && npm exec -y -- svelte-check --tsgo'
			);
			expect(pkg.scripts.prefixed).toBe(
				'npm exec --silent -- svelte-check --tsgo --tsconfig ./tsconfig.json && npm exec -y -- svelte-check --tsgo'
			);
			expect(pkg.scripts.ci).toBe('npm exec --loglevel=error --yes=false -- svelte-check --tsgo');
			expect(pkg.scripts.workspace).toBe('npm exec --silent --workspace=other -- svelte-check');
			expect(pkg.scripts.other).toBe(
				'npm exec svelte-check --workspace=other -- --tsconfig ./tsconfig.json'
			);
			expect(pkg.scripts.svelte).toBe('svelte-check --no-tsconfig');

			expect(shouldUseTsgo(root, ['--workspace', 'app'])).toBe(true);
			expect(shouldUseTsgo(root, ['--workspace=.', '--tsconfig', 'app/tsconfig.json'])).toBe(true);
			expect(shouldUseTsgo(cwd, ['--no-tsconfig'])).toBe(false);

			// A workspace can inherit the compiler from the root or declare its own.
			fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(pkg));
			fs.writeFileSync(manifest, '{}');
			expect(shouldUseTsgo(root, ['--workspace', 'app'])).toBe(true);
			fs.writeFileSync(manifest, '{"devDependencies":{"typescript":"^6.0.0"}}');
			expect(shouldUseTsgo(root, ['--workspace', 'app'])).toBe(false);
		}
	);

	it.for(['pnpm', 'npm'])(
		'keeps ESLint compiler aliases local with TypeScript 7 at the %s workspace root',
		async (manager, { onTestFinished }) => {
			const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-eslint-'));
			onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));
			const cwd = path.join(root, 'app');
			fs.mkdirSync(cwd);
			const npm = manager === 'npm';
			const manifest = path.join(root, 'package.json');
			const pkg = JSON.stringify({
				workspaces: npm ? ['app'] : undefined,
				devDependencies: { typescript: '~7.1.2' }
			});
			fs.writeFileSync(manifest, pkg);
			if (!npm) fs.writeFileSync(path.join(root, 'pnpm-workspace.yaml'), 'packages: [app]\n');
			fs.writeFileSync(path.join(cwd, 'tsconfig.json'), '{}');
			const child = path.join(cwd, 'package.json');
			fs.writeFileSync(child, npm ? '{"devDependencies":{"typescript":"^7.1.2"}}' : '{}');

			const result = await runClosedStdin(
				['add', 'eslint', '--package-manager', manager, '--no-git-check', '--no-install'],
				cwd
			);
			expect(result.exitCode, result.stdout + result.stderr).toBe(0);
			expect(fs.readFileSync(manifest, 'utf8')).toBe(pkg);
			const deps = JSON.parse(fs.readFileSync(child, 'utf8')).devDependencies;
			expect(deps.typescript).toBe('npm:@typescript/typescript6@^6.0.2');
			expect(deps['@typescript/native']).toBe(
				npm ? 'npm:typescript@^7.1.2' : 'npm:typescript@~7.1.2'
			);
			expect(result.stdout.includes('--install-strategy=nested')).toBe(npm);
		}
	);

	it('keeps the TypeScript aliases together when an ESLint catalog update needs confirmation', async ({
		onTestFinished
	}) => {
		const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-eslint-'));
		onTestFinished(() => fs.rmSync(cwd, { recursive: true, force: true }));
		const manifest = path.join(cwd, 'package.json');
		const pkg = JSON.stringify({ devDependencies: { typescript: '^7.1.2', eslint: 'catalog:' } });
		fs.writeFileSync(manifest, pkg);
		fs.writeFileSync(path.join(cwd, 'tsconfig.json'), '{}');
		fs.writeFileSync(path.join(cwd, 'pnpm-workspace.yaml'), 'catalog:\n  eslint: ^9.0.0\n');
		const args = ['add', 'eslint', '--no-git-check', '--no-install'];
		const blocked = await runClosedStdin(args, cwd);
		expect(blocked.exitCode).toBe(1);
		expect(blocked.stdout).toContain('--update-catalogs');
		expect(fs.readFileSync(manifest, 'utf8')).toBe(pkg);
		const retry = await runClosedStdin([...args, '--update-catalogs'], cwd);
		expect(retry.exitCode, retry.stdout + retry.stderr).toBe(0);
		expect(
			JSON.parse(fs.readFileSync(manifest, 'utf8')).devDependencies['@typescript/native']
		).toBe('npm:typescript@^7.1.2');
	});

	it('exits nonzero when an add-on cannot resolve a catalog entry', async ({ onTestFinished }) => {
		const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-add-error-'));
		onTestFinished(() => fs.rmSync(cwd, { recursive: true, force: true }));
		fs.writeFileSync(path.join(cwd, 'package.json'), '{"devDependencies":{"prettier":"catalog:"}}');
		fs.writeFileSync(path.join(cwd, 'pnpm-workspace.yaml'), 'catalog: {}\n');
		const result = await runClosedStdin(['add', 'prettier', '--no-git-check', '--no-install'], cwd);
		expect(result.stdout).toContain('Cannot resolve prettier');
		expect(result.exitCode).toBe(1);
	});

	it(
		'requires explicit consent before migrating a shared catalog',
		{ timeout: 30_000 },
		async () => {
			const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-catalog-'));
			try {
				const cwd = path.join(root, 'app');
				fs.mkdirSync(cwd);
				const manifest = path.join(cwd, 'package.json');
				const pkg = JSON.stringify({
					devDependencies: {
						svelte: 'catalog:',
						typescript: 'catalog:tools',
						'@typescript/native-preview': 'latest'
					},
					scripts: { check: 'svelte-check --tsgo' }
				});
				fs.writeFileSync(manifest, pkg);
				const file = path.join(root, 'pnpm-workspace.yaml');
				const yaml = `packages: [app, other]
catalog:
  svelte: ^5.59.0 # shared
  typescript: ^5.0.0
catalogs:
  tools:
    typescript: ^6.0.0
`;
				fs.writeFileSync(file, yaml);
				const args = ['migrate', 'typescript-7', '--no-git-check', '--confirm', '--no-install'];
				const blocked = await runClosedStdin(args, cwd);
				expect(blocked.exitCode).toBe(1);
				expect(blocked.stdout).toContain('--confirm --update-catalogs');
				expect(blocked.stdout).toContain('pnpm-workspace.yaml');
				expect(blocked.stdout).toContain('all workspace packages');
				expect(fs.readFileSync(file, 'utf8')).toBe(yaml);
				expect(fs.readFileSync(manifest, 'utf8')).toBe(pkg);

				const result = await runClosedStdin([...args, '--update-catalogs'], cwd);
				expect(result.exitCode, result.stdout + result.stderr).toBe(0);
				expect(result.stdout).toContain('all workspace packages');
				expect(fs.readFileSync(file, 'utf8')).toBe(
					yaml.replace('5.59.0', '5.60.0').replace('6.0.0', '7.1.0')
				);
				const updated = JSON.parse(fs.readFileSync(manifest, 'utf8'));
				expect(updated.scripts.check).toBe('svelte-check');
				expect(updated.devDependencies).toEqual({
					svelte: 'catalog:',
					typescript: 'catalog:tools',
					'@sveltejs/ts-content-mapper': '^0.2.0'
				});
				expect((await runClosedStdin(args, cwd)).exitCode).toBe(0);
			} finally {
				fs.rmSync(root, { recursive: true, force: true });
			}
		}
	);

	it(
		'only validates anchored catalog edits for files being migrated',
		{ timeout: 30_000 },
		async ({ onTestFinished }) => {
			const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-anchor-'));
			onTestFinished(() => fs.rmSync(cwd, { recursive: true, force: true }));
			const manifest = path.join(cwd, 'package.json');
			const pkg = JSON.stringify({
				devDependencies: { svelte: 'catalog:', '@typescript/native': 'latest' },
				scripts: { check: 'svelte-check --tsgo' }
			});
			const file = path.join(cwd, 'pnpm-workspace.yaml');
			const yaml = 'catalog: &shared\n  svelte: ^5.50.0\ncatalogs:\n  stable: *shared\n';
			const config = path.join(cwd, 'tsconfig.json');
			fs.writeFileSync(manifest, pkg);
			fs.writeFileSync(file, yaml);
			fs.writeFileSync(config, '{}');

			const migration = ['migrate', 'typescript-7'];
			const listing = await runClosedStdin([...migration, '--tasks'], cwd);
			expect(listing.exitCode, listing.stdout + listing.stderr).toBe(0);
			expect(listing.stdout).toContain('package-json');
			expect(listing.stdout).not.toContain('Catalog updates');

			const args = [...migration, '--no-git-check', '--confirm', '--no-install'];
			const failed = await runClosedStdin([...args, '--update-catalogs'], cwd);
			expect(failed.exitCode).toBe(1);
			expect(failed.stdout).toContain('YAML anchor');
			expect(fs.readFileSync(manifest, 'utf8')).toBe(pkg);
			expect(fs.readFileSync(file, 'utf8')).toBe(yaml);
			expect(fs.readFileSync(config, 'utf8')).toBe('{}');

			const filtered = await runClosedStdin([...args, '--files', 'package.json'], cwd);
			expect(filtered.exitCode, filtered.stdout + filtered.stderr).toBe(0);
			expect(filtered.stdout).not.toContain('Catalog updates');
			expect(filtered.stdout).toContain('pnpm-workspace.yaml');
			expect(fs.readFileSync(file, 'utf8')).toBe(yaml);
			expect(fs.readFileSync(config, 'utf8')).toBe('{}');
			const updated = JSON.parse(fs.readFileSync(manifest, 'utf8'));
			expect(updated.devDependencies.svelte).toBe('catalog:');
			expect(updated.scripts.check).toBe('svelte-check');
		}
	);

	it(
		'requires explicit consent for shared catalog updates from sv add',
		{ timeout: 30_000 },
		async ({ onTestFinished }) => {
			const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-add-catalog-'));
			onTestFinished(() => fs.rmSync(cwd, { recursive: true, force: true }));
			const manifest = path.join(cwd, 'package.json');
			const pkg = JSON.stringify({ devDependencies: { '@sveltejs/enhanced-img': 'catalog:' } });
			const file = path.join(cwd, 'pnpm-workspace.yaml');
			const yaml = "catalog:\n  '@sveltejs/enhanced-img': ^0.1.0\n";
			fs.writeFileSync(manifest, pkg);
			fs.writeFileSync(file, yaml);
			fs.writeFileSync(path.join(cwd, 'vite.config.js'), 'export default { plugins: [] };');
			const args = [
				'add',
				'enhanced-img',
				'--no-git-check',
				'--no-install',
				'--package-manager',
				'npm'
			];

			const blocked = await runClosedStdin(args, cwd);
			expect(blocked.exitCode).toBe(1);
			expect(blocked.stdout).toContain('Rerun with --update-catalogs');
			expect(fs.readFileSync(file, 'utf8')).toBe(yaml);
			expect(fs.readFileSync(manifest, 'utf8')).toBe(pkg);

			const result = await runClosedStdin([...args, '--update-catalogs'], cwd);
			expect(result.exitCode, result.stdout + result.stderr).toBe(0);
			expect(result.stdout).toContain('all workspace packages');
			expect(fs.readFileSync(file, 'utf8')).toMatch(/'@sveltejs\/enhanced-img': \^[1-9]/);
			expect(JSON.parse(fs.readFileSync(manifest, 'utf8'))).toEqual(JSON.parse(pkg));
		}
	);

	it(
		'replaying the printed command with closed stdin creates the project',
		{ timeout: 120_000 },
		async () => {
			// like an agent would: `sv create .` with flags (as if the user picked
			// no add-ons), then replay the suggested command in a fresh directory
			const firstDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-replay-'));
			const first = await runClosedStdin(
				['create', '.', '--template', 'minimal', '--types', 'ts', '--no-add-ons', '--no-install'],
				firstDir
			);
			expect(first.exitCode, `${first.stdout}\n${first.stderr}`).toBe(0);

			const readme = fs.readFileSync(path.join(firstDir, 'README.md'), 'utf-8');
			const lines = readme.split('\n');
			const commandIndex = lines.findIndex((line) => line.includes('# recreate this project'));
			expect(commandIndex).toBeGreaterThan(-1);
			const printed = lines[commandIndex + 1]
				.trim()
				.split(/\s+/)
				.filter((token) => token !== 'npx' && !token.startsWith('sv@'));
			expect(printed[0]).toBe('create');
			// the printed command must not require prompts itself
			expect(printed).toContain('--no-add-ons');

			const replayDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-replay-'));
			const replay = await runClosedStdin(printed, replayDir);
			expect(replay.exitCode, `${replay.stdout}\n${replay.stderr}`).toBe(0);
			expect(fs.existsSync(path.join(replayDir, 'package.json'))).toBe(true);
		}
	);

	it('exits nonzero with a diagnostic when a prompt hits closed stdin', async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-eof-'));
		// no path argument -> the directory prompt cannot be answered
		const result = await runClosedStdin(['create'], dir);
		expect(result.exitCode).toBe(1);
		expect(result.stdout).toContain('No terminal is attached');
		expect(result.stdout).toContain('Where would you like your project to be created?');
		expect(result.stdout).toContain('Pass the project path');
	});

	it('fails clearly when the target directory is not empty', async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-nonempty-'));
		fs.writeFileSync(path.join(dir, 'PROMPT.md'), 'fixture\n');
		const result = await runClosedStdin(
			['create', '.', '--template', 'minimal', '--types', 'ts', '--no-install'],
			dir
		);
		expect(result.exitCode).toBe(1);
		expect(result.stdout).toContain('No terminal is attached');
		expect(result.stdout).toContain('Directory not empty');
		expect(result.stdout).toContain('--no-dir-check');
		expect(fs.existsSync(path.join(dir, 'package.json'))).toBe(false);
	});
});
