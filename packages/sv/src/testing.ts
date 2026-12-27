import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import type { Page } from '@playwright/test';
import pstree, { type PS } from 'ps-tree';
import { exec, execSync } from 'tinyexec';
import type { TestProject } from 'vitest/node';
import { add, type AddonMap, type OptionMap } from './core/engine.ts';
import { addAllowBuilds } from './core/package-manager.ts';
import { create } from './templates/index.ts';

export type ProjectVariant = 'kit-js' | 'kit-ts' | 'vite-js' | 'vite-ts';
export const variants: ProjectVariant[] = ['kit-js', 'kit-ts', 'vite-js', 'vite-ts'];

const TEMPLATES_DIR = '.templates';

export type CreateProject = (options: {
	testId: string;
	variant: ProjectVariant;
	/** @default true */
	clean?: boolean;
}) => string;

type SetupOptions = {
	cwd: string;
	variants: readonly ProjectVariant[];
	/** @default false */
	clean?: boolean;
};

function setup({ cwd, clean = false, variants }: SetupOptions): { templatesDir: string } {
	const workingDir = path.resolve(cwd);
	if (clean && fs.existsSync(workingDir)) {
		fs.rmSync(workingDir, { force: true, recursive: true });
	}

	// fetch the project types
	const templatesDir = path.resolve(workingDir, TEMPLATES_DIR);
	fs.mkdirSync(templatesDir, { recursive: true });
	for (const variant of variants) {
		const templatePath = path.resolve(templatesDir, variant);
		if (fs.existsSync(templatePath)) continue;

		if (variant === 'kit-js') {
			create({ cwd: templatePath, name: variant, template: 'minimal', types: 'checkjs' });
		} else if (variant === 'kit-ts') {
			create({ cwd: templatePath, name: variant, template: 'minimal', types: 'typescript' });
		} else if (variant === 'vite-js') {
			create({ cwd: templatePath, name: variant, template: 'svelte', types: 'none' });
		} else if (variant === 'vite-ts') {
			create({ cwd: templatePath, name: variant, template: 'svelte', types: 'typescript' });
		} else {
			throw new Error(`Unknown project variant: ${variant}`);
		}
	}

	return { templatesDir };
}

type CreateOptions = { cwd: string; testName: string; templatesDir: string };

function createProject({ cwd, testName, templatesDir }: CreateOptions): CreateProject {
	// create the reference dir
	const testDir = path.resolve(cwd, testName);
	fs.mkdirSync(testDir, { recursive: true });
	return ({ testId, variant, clean = true }) => {
		const targetDir = path.resolve(testDir, testId);
		if (clean && fs.existsSync(targetDir)) {
			fs.rmSync(targetDir, { force: true, recursive: true });
		}
		const templatePath = path.resolve(templatesDir, variant);
		fs.cpSync(templatePath, targetDir, { recursive: true, force: true });
		return targetDir;
	};
}

type PreviewOptions = { cwd: string; command?: string };

async function startPreview({
	cwd,
	command = 'npm run preview'
}: PreviewOptions): Promise<{ url: string; close: () => Promise<void> }> {
	const [cmd, ...args] = command.split(' ');
	const proc = exec(cmd, args, { nodeOptions: { cwd }, throwOnError: true, timeout: 66_999 });

	const close = async () => {
		if (!proc.pid) return;
		await terminate(proc.pid);
	};

	return await new Promise((resolve, reject) => {
		if (!proc.process?.stdout) return reject('impossible state');

		proc.process.stdout.on('data', (data: Buffer) => {
			const value = data.toString();

			// extract dev server url from console output
			const regexUnicode = /[^\x20-\xaf]+/g;
			const withoutUnicode = value.replace(regexUnicode, '');

			const regexUnicodeDigits = /\[[0-9]{1,2}m/g;
			const withoutColors = withoutUnicode.replace(regexUnicodeDigits, '');

			const regexUrl = /http:\/\/[^:\s]+:[0-9]+\//g;
			const urls = withoutColors.match(regexUrl);

			if (urls && urls.length > 0) {
				const url = urls[0];
				resolve({ url, close });
			}
		});
	});
}

async function getProcessTree(pid: number) {
	return new Promise<readonly PS[]>((res, rej) => {
		pstree(pid, (err, children) => {
			if (err) rej(err);
			res(children);
		});
	});
}

async function terminate(pid: number) {
	if (process.platform === 'win32') {
		// on windows, use taskkill to terminate the process tree
		await exec('taskkill', ['/PID', `${pid}`, '/T', '/F']);
		return;
	}
	const children = await getProcessTree(pid);
	// the process tree is ordered from parents -> children,
	// so we'll iterate in the reverse order to terminate the children first
	for (let i = children.length - 1; i >= 0; i--) {
		const child = children[i];
		const pid = Number(child.PID);
		kill(pid);
	}
	kill(pid);
}

function kill(pid: number) {
	try {
		process.kill(pid);
	} catch {
		// this can happen if a process has been automatically terminated.
	}
}

declare module 'vitest' {
	export interface ProvidedContext {
		testDir: string;
		templatesDir: string;
		variants: ProjectVariant[];
	}
}

export function setupGlobal({
	TEST_DIR,
	pre,
	post
}: {
	TEST_DIR: string;
	pre?: () => Promise<void>;
	post?: () => Promise<void>;
}): ({ provide }: TestProject) => Promise<() => Promise<void>> {
	return async function ({ provide }: TestProject) {
		await pre?.();

		// downloads different project configurations (sveltekit, js/ts, vite-only, etc)
		const { templatesDir } = setup({ cwd: TEST_DIR, variants });

		provide('testDir', TEST_DIR);
		provide('templatesDir', templatesDir);
		provide('variants', variants);

		return async () => {
			await post?.();
		};
	};
}

export type Fixtures = {
	page: Page;
	cwd(addonTestCase: AddonTestCase<any>): string;
};

export type AddonTestCase<Addons extends AddonMap> = {
	variant: ProjectVariant;
	kind: { type: string; options: OptionMap<Addons> };
};

export type SetupTestOptions<Addons extends AddonMap> = {
	kinds: Array<AddonTestCase<Addons>['kind']>;
	filter?: (addonTestCase: AddonTestCase<Addons>) => boolean;
	browser?: boolean;
	// todo: invert this in the next major
	/** @default true */
	install?: boolean;
	preAdd?: (o: { addonTestCase: AddonTestCase<Addons>; cwd: string }) => Promise<void> | void;
};

export type PrepareServerOptions = {
	cwd: string;
	page: Page;
	/** @default 'pnpm build' */
	buildCommand?: string;
	/** @default 'pnpm preview' */
	previewCommand?: string;
	/**
	 * Vitest's `expect`, injected by `createSetupTest`. Used to make a Vitest-counted
	 * assertion that the preview loaded, which also satisfies `requireAssertions` for
	 * tests that otherwise only assert through Playwright's (untracked) `expect`.
	 */
	expect?: VitestContext['expect'];
};

export type PrepareServerReturn = {
	url: string;
	close: () => Promise<void>;
};

// on windows libsql crashes the build when only loaded in an exiting sveltekit worker
// so load it in the main thread too, https://github.com/tursodatabase/libsql-js/issues/249
function buildEnv(cwd: string): Record<string, string> | undefined {
	if (process.platform !== 'win32') return;
	const pkg = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'));
	if (!pkg.dependencies?.['@libsql/client'] && !pkg.devDependencies?.['@libsql/client']) return;
	const nodeOptions = [process.env.NODE_OPTIONS, '--import=@libsql/client'];
	return { NODE_OPTIONS: nodeOptions.filter(Boolean).join(' ') };
}

// installs dependencies, builds the project, and spins up the preview server
export async function prepareServer({
	cwd,
	page,
	buildCommand = 'pnpm build',
	previewCommand = 'pnpm preview',
	expect
}: PrepareServerOptions): Promise<PrepareServerReturn> {
	// build project
	if (buildCommand) {
		const [cmd, ...args] = buildCommand.split(' ');
		const build = execSync(cmd, args, { nodeOptions: { cwd, env: buildEnv(cwd) } });
		if (build.exitCode !== 0) {
			throw new Error(`build failed in ${cwd}\nstdout:\n${build.stdout}\nstderr:\n${build.stderr}`);
		}
	}

	// start preview server
	const { url, close } = await startPreview({ cwd, command: previewCommand });

	// increases timeout as 30s is not always enough when running the full suite
	page.setDefaultNavigationTimeout(62_000);

	// Newer Chrome (Chrome for Testing, bundled with Playwright >= 1.57) automatically
	// requests this DevTools endpoint on navigation; the preview server never answers it,
	// so the page's `load` event never fires and `page.goto` times out. Short-circuit it.
	await page.route('**/.well-known/appspecific/com.chrome.devtools.json', (route) =>
		route.fulfill({ status: 404, body: '' })
	);

	try {
		// navigate to the page
		const response = await page.goto(url);
		// assert the preview server actually served the page. this also acts as the
		// Vitest-counted assertion required by `requireAssertions` for tests that
		// otherwise only assert through Playwright's (untracked) `expect`
		expect?.(response?.ok(), `preview server did not serve ${url}`)?.toBe(true);
	} catch (e) {
		// cleanup in the instance of a timeout
		await close();
		throw e;
	}

	return { url, close };
}

export type PlaywrightContext = Pick<typeof import('@playwright/test'), 'chromium'>;

export type VitestContext = Pick<
	typeof import('vitest'),
	'inject' | 'test' | 'beforeAll' | 'beforeEach' | 'expect'
>;

export function createSetupTest(
	vitest: VitestContext,
	playwright?: PlaywrightContext
): <Addons extends AddonMap>(
	addons: Addons,
	options?: SetupTestOptions<Addons>
) => {
	test: import('vitest').TestAPI<Fixtures>;
	testCases: Array<AddonTestCase<AddonMap>>;
	prepareServer: typeof prepareServer;
} {
	return function setupTest<Addons extends AddonMap>(
		addons: Addons,
		options?: SetupTestOptions<Addons>
	) {
		const { inject, test: vitestTest, beforeAll, beforeEach, expect } = vitest;

		const test = vitestTest.extend({}) as unknown as import('vitest').TestAPI<Fixtures>;

		const cwd = inject('testDir');
		const templatesDir = inject('templatesDir');
		const variants = inject('variants');

		// `install` defaults to `true` to stay backwards compatible, since `createSetupTest`
		// is a public API (https://svelte.dev/docs/cli/community#Testing).
		// Suites that don't need `node_modules` (file-assertion suites) should opt out with
		// `install: false`. Consider flipping the default to `false` in the next major.
		const { browser: withBrowser = true, install: withInstall = true } = options ?? {};

		let create: ReturnType<typeof createProject>;
		let browser: Awaited<ReturnType<typeof import('@playwright/test').chromium.launch>>;

		if (withBrowser) {
			beforeAll(async () => {
				let chromium: Awaited<typeof import('@playwright/test')>['chromium'];
				if (playwright) {
					chromium = playwright.chromium;
				} else {
					try {
						({ chromium } = await import('@playwright/test'));
					} catch {
						throw new Error(
							'Browser testing requires @playwright/test. Install it with: pnpm add -D @playwright/test'
						);
					}
				}
				browser = await chromium.launch();
				return async () => {
					await browser.close();
				};
			});
		}

		const testCases: Array<AddonTestCase<Addons>> = [];
		for (const kind of options?.kinds ?? []) {
			for (const variant of variants) {
				const addonTestCase = { variant, kind };
				if (options?.filter === undefined || options.filter(addonTestCase)) {
					testCases.push(addonTestCase);
				}
			}
		}

		let testName: string;
		test.beforeAll(async (_ctx, suite) => {
			testName = path.dirname(suite.file.filepath).split('/').at(-1)!;

			create = createProject({ cwd, templatesDir, testName });

			fs.writeFileSync(
				path.resolve(cwd, testName, 'pnpm-workspace.yaml'),
				"packages:\n  - '**/*'",
				'utf8'
			);

			fs.writeFileSync(
				path.resolve(cwd, testName, 'package.json'),
				JSON.stringify({
					name: `${testName}-workspace-root`,
					private: true
				})
			);

			for (const addonTestCase of testCases) {
				const { variant, kind } = addonTestCase;
				const cwd = create({ testId: `${kind.type}-${variant}`, variant });

				const metaPath = path.resolve(cwd, 'meta.json');
				fs.writeFileSync(metaPath, JSON.stringify({ variant, kind }, null, '\t'), 'utf8');

				if (options?.preAdd) {
					await options.preAdd({ addonTestCase, cwd });
				}
				await add({
					cwd,
					addons,
					options: kind.options,
					packageManager: 'pnpm'
				});
				addAllowBuilds({ cwd, packageManager: 'pnpm', packages: ['esbuild'] });
			}

			if (withInstall) {
				const installDir = path.resolve(cwd, testName);
				const install = await exec('pnpm', ['install'], { nodeOptions: { cwd: installDir } });
				if (install.exitCode !== 0) {
					throw new Error(
						`pnpm install failed in ${installDir}\n  stdout: ${install.stdout}\n  stderr: ${install.stderr}`
					);
				}
			}
		});

		beforeEach<Fixtures>(async (ctx) => {
			let browserCtx: Awaited<ReturnType<typeof browser.newContext>>;
			if (withBrowser) {
				browserCtx = await browser.newContext();
				ctx.page = await browserCtx.newPage();
			}

			ctx.cwd = (addonTestCase) => {
				return path.join(cwd, testName, `${addonTestCase.kind.type}-${addonTestCase.variant}`);
			};

			return async () => {
				if (withBrowser) {
					await browserCtx.close();
				}
			};
		});

		return {
			test,
			testCases,
			// inject vitest's `expect` so the preview navigation makes a tracked assertion
			prepareServer: (options) => prepareServer({ expect, ...options })
		};
	};
}
