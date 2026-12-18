import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { transforms } from '@sveltejs/sv-utils';
import { describe, expect, test } from 'vitest';
import { prepareSvApi } from '../../../core/engine.ts';
import { createWorkspace } from '../../../core/workspace.ts';
import type { TaskWithOptions } from '../../index.ts';
import typescript7Migration from './index.ts';
import addTypesTask, { readKitFileSettings } from './tasks/add-types.ts';
import {
	addTypesToFile,
	classifyKitFile,
	type KitFileSettings
} from './tasks/add-types/migrate.ts';
import packageJsonTask, { stripTsgoFlagsFromSvelteCheck } from './tasks/package-json.ts';
import tsconfigTask from './tasks/tsconfig.ts';

const defaultSettings: KitFileSettings = {
	routesPath: 'src/routes',
	paramsPath: 'src/params',
	serverHooksPath: 'src/hooks.server',
	clientHooksPath: 'src/hooks.client',
	universalHooksPath: 'src/hooks'
};

function transformFile(
	filePath: string,
	content: string,
	options: {
		kitHooksImportPath?: '@sveltejs/kit' | '@sveltejs/kit/hooks';
		settings?: KitFileSettings;
	} = {}
): string | false {
	const fileKind = classifyKitFile(filePath, options.settings ?? defaultSettings);
	if (!fileKind) return false;

	return transforms.script(({ ast, comments }) => {
		if (
			!addTypesToFile(ast, fileKind, {
				kitHooksImportPath: options.kitHooksImportPath ?? '@sveltejs/kit/hooks',
				comments
			})
		) {
			return false;
		}
	})(content);
}

describe('classifyKitFile', () => {
	test('classifies route files including layout resets for .ts and .js', () => {
		expect(classifyKitFile('src/routes/+page.ts', defaultSettings)).toEqual({
			kind: 'route',
			routeKind: '+page',
			language: 'ts'
		});
		expect(classifyKitFile('src/routes/+page.js', defaultSettings)).toEqual({
			kind: 'route',
			routeKind: '+page',
			language: 'js'
		});
		expect(classifyKitFile('src/routes/blog/[slug]/+page.server.ts', defaultSettings)).toEqual({
			kind: 'route',
			routeKind: '+page.server',
			language: 'ts'
		});
		expect(classifyKitFile('src/routes/+layout.ts', defaultSettings)).toEqual({
			kind: 'route',
			routeKind: '+layout',
			language: 'ts'
		});
		expect(classifyKitFile('src/routes/+layout.server.js', defaultSettings)).toEqual({
			kind: 'route',
			routeKind: '+layout.server',
			language: 'js'
		});
		expect(classifyKitFile('src/routes/api/+server.ts', defaultSettings)).toEqual({
			kind: 'route',
			routeKind: '+server',
			language: 'ts'
		});
		expect(classifyKitFile('src/routes/admin/+page@.ts', defaultSettings)).toEqual({
			kind: 'route',
			routeKind: '+page',
			language: 'ts'
		});
		expect(classifyKitFile('src/routes/admin/+layout@root.js', defaultSettings)).toEqual({
			kind: 'route',
			routeKind: '+layout',
			language: 'js'
		});
	});

	test('classifies hooks files including index variants for .ts and .js', () => {
		expect(classifyKitFile('src/hooks.server.ts', defaultSettings)).toEqual({
			kind: 'hooks.server',
			language: 'ts'
		});
		expect(classifyKitFile('src/hooks.server/index.js', defaultSettings)).toEqual({
			kind: 'hooks.server',
			language: 'js'
		});
		expect(classifyKitFile('src/hooks.client.js', defaultSettings)).toEqual({
			kind: 'hooks.client',
			language: 'js'
		});
		expect(classifyKitFile('src/hooks.client/index.ts', defaultSettings)).toEqual({
			kind: 'hooks.client',
			language: 'ts'
		});
		expect(classifyKitFile('src/hooks.ts', defaultSettings)).toEqual({
			kind: 'hooks.universal',
			language: 'ts'
		});
		expect(classifyKitFile('src/hooks/index.js', defaultSettings)).toEqual({
			kind: 'hooks.universal',
			language: 'js'
		});
	});

	test('classifies param matchers and ignores tests', () => {
		expect(classifyKitFile('src/params/integer.ts', defaultSettings)).toEqual({
			kind: 'params',
			language: 'ts'
		});
		expect(classifyKitFile('src/params/integer.js', defaultSettings)).toEqual({
			kind: 'params',
			language: 'js'
		});
		expect(classifyKitFile('src/params/integer.test.ts', defaultSettings)).toBeUndefined();
		expect(classifyKitFile('src/params/integer.spec.js', defaultSettings)).toBeUndefined();
		expect(classifyKitFile('src/params/nested/integer.ts', defaultSettings)).toBeUndefined();
	});

	test('ignores non-js/ts, declaration, test, and out-of-tree files', () => {
		expect(classifyKitFile('src/routes/+page.svelte', defaultSettings)).toBeUndefined();
		expect(classifyKitFile('src/routes/+page.d.ts', defaultSettings)).toBeUndefined();
		expect(classifyKitFile('src/routes/+page.test.ts', defaultSettings)).toBeUndefined();
		expect(classifyKitFile('src/routes/+page@foo.test.js', defaultSettings)).toBeUndefined();
		expect(classifyKitFile('src/routes/helper.ts', defaultSettings)).toBeUndefined();
		expect(classifyKitFile('tests/+page.ts', defaultSettings)).toBeUndefined();
		expect(classifyKitFile('src/my-hooks.ts', defaultSettings)).toBeUndefined();
	});

	test('normalizes Windows separators and custom paths', () => {
		const customSettings: KitFileSettings = {
			routesPath: 'app/routes',
			paramsPath: 'app/matchers',
			serverHooksPath: 'app/server-hooks',
			clientHooksPath: 'app/client-hooks',
			universalHooksPath: 'app/universal-hooks'
		};

		expect(classifyKitFile('app\\routes\\+page.ts', customSettings)).toEqual({
			kind: 'route',
			routeKind: '+page',
			language: 'ts'
		});
		expect(classifyKitFile('app\\matchers\\id.js', customSettings)).toEqual({
			kind: 'params',
			language: 'js'
		});
		expect(classifyKitFile('app\\server-hooks\\index.ts', customSettings)).toEqual({
			kind: 'hooks.server',
			language: 'ts'
		});
	});
});

describe('addTypesToFile (TypeScript)', () => {
	test('skips primitive route option exports (prerender, trailingSlash, ssr, csr)', () => {
		expect(
			transformFile(
				'src/routes/+page.ts',
				`export const prerender = true;
export const trailingSlash = 'always';
export const ssr = false;
export const csr = true;`
			)
		).toBe(false);
	});

	test('uses @sveltejs/kit for SvelteKit 2 hooks', () => {
		const server = transformFile(
			'src/hooks.server.ts',
			`export const handle = async ({ event, resolve }) => resolve(event);
export function handleError({ error }) {
	return { message: String(error) };
}
export const handleFetch = async ({ request, fetch }) => fetch(request);`,
			{ kitHooksImportPath: '@sveltejs/kit' }
		);

		expect(server).toBe(
			`import type { Handle, HandleServerError, HandleFetch } from '@sveltejs/kit';

export const handle: Handle = async ({ event, resolve }) => resolve(event);

export function handleError({ error }: Parameters<HandleServerError>[0]): ReturnType<HandleServerError> {
	return { message: String(error) };
}

export const handleFetch: HandleFetch = async ({ request, fetch }) => fetch(request);`
		);

		const client = transformFile(
			'src/hooks.client.ts',
			`export async function handleError(input) {
	console.error(input.error);
}`,
			{ kitHooksImportPath: '@sveltejs/kit' }
		);
		expect(client).toBe(
			`import type { HandleClientError } from '@sveltejs/kit';

export async function handleError(input: Parameters<HandleClientError>[0]): Promise<Awaited<ReturnType<HandleClientError>>> {
	console.error(input.error);
}`
		);

		const universal = transformFile(
			'src/hooks.ts',
			`export const reroute = ({ url }) => url.pathname;`,
			{ kitHooksImportPath: '@sveltejs/kit' }
		);
		expect(universal).toBe(
			`import type { Reroute } from '@sveltejs/kit';

export const reroute: Reroute = ({ url }) => url.pathname;`
		);
	});

	test('handles all API methods in +server.ts', () => {
		const output = transformFile(
			'src/routes/api/+server.ts',
			`export const GET = (e) => new Response(e.url.pathname);
export const PUT = async (e) => new Response(e.url.pathname);
export function PATCH(e) {
	return new Response(e.url.pathname);
}
export async function OPTIONS(e) {
	return new Response(e.url.pathname);
}
export function HEAD(e): Response {
	return new Response(null);
}`
		);

		expect(output).toBe(
			`import type { RequestHandler, RequestEvent } from './$types';

export const GET: RequestHandler = (e) => new Response(e.url.pathname);
export const PUT: RequestHandler = async (e) => new Response(e.url.pathname);

export function PATCH(e: RequestEvent): Response | Promise<Response> {
	return new Response(e.url.pathname);
}

export async function OPTIONS(e: RequestEvent): Promise<Response> {
	return new Response(e.url.pathname);
}

export function HEAD(e: RequestEvent): Response {
	return new Response(null);
}`
		);
	});

	test('handles parameter edge cases for load', () => {
		expect(transformFile('src/routes/+page.ts', `export const load = e => ({ url: e.url });`)).toBe(
			`import type { PageLoadEvent } from './$types';

export const load = (e: PageLoadEvent) => ({ url: e.url });`
		);

		expect(
			transformFile('src/routes/+page.ts', `export const load = (async (e) => ({ url: e.url }));`)
		).toBe(
			`import type { PageLoadEvent } from './$types';

export const load = async (e: PageLoadEvent) => ({ url: e.url });`
		);

		expect(
			transformFile(
				'src/routes/+page.ts',
				`export function load(e = defaultEvent) {
	return { url: e.url };
}`
			)
		).toBe(
			`import type { PageLoadEvent } from './$types';

export function load(e: PageLoadEvent = defaultEvent) {
	return { url: e.url };
}`
		);

		expect(
			transformFile(
				'src/routes/+page.ts',
				`export function load(e?) {
	return { e };
}`
			)
		).toBe(
			`import type { PageLoadEvent } from './$types';

export function load(e?: PageLoadEvent) {
	return { e };
}`
		);

		expect(transformFile('src/routes/+page.ts', `export const load = a || b;`)).toBe(
			`import type { PageLoad } from './$types';

export const load = (a || b) satisfies PageLoad;`
		);
	});

	test('skips 0-param, 2-param, rest-param, and already-typed exports', () => {
		expect(
			transformFile('src/routes/+page.ts', `export function load() { return { a: 1 }; }`)
		).toBe(false);
		expect(transformFile('src/routes/+page.ts', `export const load = () => ({ a: 1 });`)).toBe(
			false
		);
		expect(
			transformFile('src/routes/+page.ts', `export function load(a, b) { return { a, b }; }`)
		).toBe(false);
		expect(
			transformFile('src/routes/+page.ts', `export function load(...args) { return { args }; }`)
		).toBe(false);
		expect(
			transformFile('src/routes/+page.ts', `export const load = ((e) => ({ e })) as PageLoad;`)
		).toBe(false);
		expect(
			transformFile(
				'src/routes/+page.ts',
				`export function entries(): Array<{ slug: string }> { return []; }`
			)
		).toBe(false);
		expect(
			transformFile('src/routes/api/+server.ts', `export function GET() { return new Response(); }`)
		).toBe(false);
		expect(
			transformFile('src/hooks.server.ts', `export const handle = sequence(first, second);`)
		).toBe(false);
	});

	test('reuses existing imports, aliases, and ./$types.js specifiers', () => {
		const reusedAlias = transformFile(
			'src/routes/+page.ts',
			`import type { PageLoadEvent as KitEvent } from './$types';

export function load(event) {
	return { url: event.url };
}`
		);
		expect(reusedAlias).toBe(
			`import type { PageLoadEvent as KitEvent } from './$types';

export function load(event: KitEvent) {
	return { url: event.url };
}`
		);

		const preservedExtension = transformFile(
			'src/routes/+page.server.ts',
			`import type { Actions } from './$types.js';

export function load(event) {
	return { url: event.url };
}

export const actions = {
	default: async () => ({})
} satisfies Actions;`
		);
		expect(preservedExtension).toBe(
			`import type { Actions, PageServerLoadEvent } from './$types.js';

export function load(event: PageServerLoadEvent) {
	return { url: event.url };
}

export const actions = { default: async () => ({}) } satisfies Actions;`
		);

		const mergedValueImport = transformFile(
			'src/hooks.server.ts',
			`import { sequence } from '@sveltejs/kit/hooks';

export const handleError = ({ error }) => ({ message: String(error) });
export const handle = sequence();`
		);
		expect(mergedValueImport).toBe(
			`import { sequence, type HandleServerError } from '@sveltejs/kit/hooks';

export const handleError: HandleServerError = ({ error }) => ({ message: String(error) });
export const handle = sequence();`
		);
	});

	test('avoids collisions with existing top-level bindings', () => {
		const output = transformFile(
			'src/routes/+page.ts',
			`type PageLoadEvent = { custom: true };

export function load(event) {
	return { url: event.url };
}`
		);
		expect(output).toBe(
			`import type { PageLoadEvent as PageLoadEvent2 } from './$types';

type PageLoadEvent = { custom: true };

export function load(event: PageLoadEvent2) {
	return { url: event.url };
}`
		);
	});

	test('annotates param matchers with arrow functions and preserves type predicates', () => {
		expect(
			transformFile('src/params/slug.ts', `export const match = (param) => /^[a-z]+$/.test(param);`)
		).toBe(`export const match = (param: string): boolean => (/^[a-z]+$/).test(param);`);

		expect(
			transformFile(
				'src/params/fruit.ts',
				`export const match = (param): param is 'apple' | 'orange' => param === 'apple' || param === 'orange';`
			)
		).toBe(
			`export const match = (param: string): param is 'apple' | 'orange' => param === 'apple' || param === 'orange';`
		);
	});

	test('annotates sync function entries in +page.ts and skips entries in +layout.ts', () => {
		expect(
			transformFile(
				'src/routes/+page.ts',
				`export function entries() {
	return [{ slug: 'a' }];
}`
			)
		).toBe(
			`import type { EntryGenerator } from './$types';

export function entries(): ReturnType<EntryGenerator> {
	return [{ slug: 'a' }];
}`
		);

		expect(
			transformFile(
				'src/routes/+layout.ts',
				`export function entries() {
	return [{ slug: 'a' }];
}`
			)
		).toBe(false);
	});
});

describe('addTypesToFile (JSDoc)', () => {
	test('skips primitive route option exports in .js files', () => {
		expect(
			transformFile(
				'src/routes/+page.js',
				`export const prerender = true;
export const trailingSlash = 'always';
export const ssr = false;
export const csr = true;`
			)
		).toBe(false);
	});

	test('annotates route files with JSDoc', () => {
		expect(
			transformFile(
				'src/routes/+page.js',
				`export function load({ params }) {
	return { slug: params.slug };
}`
			)
		).toBe(
			`/**
 * @param {import('./$types').PageLoadEvent} arg0
 */
export function load({ params }) {
	return { slug: params.slug };
}`
		);

		expect(transformFile('src/routes/+layout.js', `export const load = createLoad();`)).toBe(
			`/**
 * @satisfies {import('./$types').LayoutLoad}
 */
export const load = createLoad();`
		);

		expect(
			transformFile(
				'src/routes/+layout.server.js',
				`export async function load(event) {
	return { user: event.locals.user };
}`
			)
		).toBe(
			`/**
 * @param {import('./$types').LayoutServerLoadEvent} event
 */
export async function load(event) {
	return { user: event.locals.user };
}`
		);
	});

	test('annotates hooks files with JSDoc for SvelteKit 2 and 3', () => {
		expect(
			transformFile(
				'src/hooks.server.js',
				`export const handle = async ({ event, resolve }) => resolve(event);
export function handleError({ error }) {
	return { message: String(error) };
}
export const handleFetch = async ({ request, fetch }) => fetch(request);`,
				{ kitHooksImportPath: '@sveltejs/kit' }
			)
		).toBe(
			`/**
 * @type {import('@sveltejs/kit').Handle}
 */
export const handle = async ({ event, resolve }) => resolve(event);

/**
 * @type {import('@sveltejs/kit').HandleServerError}
 */
export function handleError({ error }) {
	return { message: String(error) };
}

/**
 * @type {import('@sveltejs/kit').HandleFetch}
 */
export const handleFetch = async ({ request, fetch }) => fetch(request);`
		);

		expect(
			transformFile(
				'src/hooks.client.js',
				`export const handleError = ({ error }) => ({ message: String(error) });`,
				{ kitHooksImportPath: '@sveltejs/kit/hooks' }
			)
		).toBe(
			`/**
 * @type {import('@sveltejs/kit/hooks').HandleClientError}
 */
export const handleError = ({ error }) => ({ message: String(error) });`
		);

		expect(
			transformFile('src/hooks.js', `export function reroute({ url }) { return url.pathname; }`, {
				kitHooksImportPath: '@sveltejs/kit/hooks'
			})
		).toBe(
			`/**
 * @type {import('@sveltejs/kit/hooks').Reroute}
 */
export function reroute({ url }) {
	return url.pathname;
}`
		);
	});

	test('annotates param matchers in .js files and preserves existing @returns', () => {
		expect(
			transformFile('src/params/slug.js', `export const match = (value) => value.length > 0;`)
		).toBe(
			`/**
 * @type {(value: string) => boolean}
 */
export const match = (value) => value.length > 0;`
		);

		expect(
			transformFile(
				'src/params/fruit.js',
				`/** @returns {param is 'apple' | 'orange'} */
export function match(param) {
	return param === 'apple' || param === 'orange';
}`
			)
		).toBe(
			`/**
 * @returns {param is 'apple' | 'orange'}
 * @param {string} param
 */
export function match(param) {
	return param === 'apple' || param === 'orange';
}`
		);
	});

	test('merges JSDoc tag into existing documentation comments', () => {
		expect(
			transformFile(
				'src/routes/+page.js',
				`/** Loads page data */
export function load(event) {
	return { url: event.url };
}`
			)
		).toBe(
			`/**
 * Loads page data
 * @param {import('./$types').PageLoadEvent} event
 */
export function load(event) {
	return { url: event.url };
}`
		);

		expect(
			transformFile(
				'src/routes/+page.js',
				`/**
 * Loads page data
 */
export function load(event) {
\treturn { url: event.url };
}`
			)
		).toBe(
			`/**
 * Loads page data
 * @param {import('./$types').PageLoadEvent} event
 */
export function load(event) {
        return { url: event.url };
}`
		);
	});

	test('skips already JSDoc-typed exports and preserves ./$types.js', () => {
		expect(
			transformFile(
				'src/routes/+page.js',
				`/** @type {import('./$types').PageLoad} */
export function load(event) {
	return { url: event.url };
}`
			)
		).toBe(false);

		expect(
			transformFile(
				'src/routes/+page.server.js',
				`export const actions = /** @satisfies {import('./$types').Actions} */ ({
	default: async () => ({})
});`
			)
		).toBe(false);

		expect(
			transformFile(
				'src/routes/+page.js',
				`export const load = (/** @param {import('./$types').PageLoadEvent} e */ async (e) => ({ e }));`
			)
		).toBe(false);

		expect(
			transformFile(
				'src/routes/+page.js',
				`export function load(/** @type {import('./$types').PageLoadEvent} */ e) {
	return { e };
}`
			)
		).toBe(false);

		expect(
			transformFile(
				'src/routes/+page.js',
				`/** @returns {Array<{ slug: string }>} */
export function entries() {
	return [];
}`
			)
		).toBe(false);

		expect(
			transformFile(
				'src/routes/+page.server.js',
				`/** @satisfies {import('./$types.js').Actions} */
export const actions = { default: async () => ({}) };

export function load(event) {
	return { url: event.url };
}`
			)
		).toBe(
			`/** @satisfies {import('./$types.js').Actions} */
export const actions = { default: async () => ({}) };

/**
 * @param {import('./$types.js').PageServerLoadEvent} event
 */
export function load(event) {
	return { url: event.url };
}`
		);
	});
});

describe('readKitFileSettings', () => {
	test.each([
		['source', 'source/'],
		['', ''],
		['.', ''],
		['./', '']
	])('resolves default paths relative to files.src %s', async (src, prefix) => {
		await withTempProject(
			{ 'svelte.config.js': `export default { kit: { files: { src: '${src}' } } };` },
			(cwd) => {
				expect(readKitFileSettings(cwd)).toEqual({
					routesPath: `${prefix}routes`,
					paramsPath: `${prefix}params`,
					serverHooksPath: `${prefix}hooks.server`,
					clientHooksPath: `${prefix}hooks.client`,
					universalHooksPath: `${prefix}hooks`
				});
			}
		)();
	});

	test('reads custom kit.files paths from svelte.config.js', () => {
		const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-add-types-'));
		try {
			fs.writeFileSync(
				path.join(cwd, 'svelte.config.js'),
				`export default {
	kit: {
		files: {
			src: 'source',
			routes: 'app/routes',
			params: 'app/params',
			hooks: {
				server: 'app/hooks/server.ts',
				client: 'app/hooks/client',
				universal: './app/hooks/universal/'
			}
		}
	}
};`
			);

			expect(readKitFileSettings(cwd)).toEqual({
				routesPath: 'app/routes',
				paramsPath: 'app/params',
				serverHooksPath: 'app/hooks/server',
				clientHooksPath: 'app/hooks/client',
				universalHooksPath: 'app/hooks/universal'
			});
		} finally {
			fs.rmSync(cwd, { recursive: true, force: true });
		}
	});

	test('reads custom kit.files paths from vite.config.ts', () => {
		const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-add-types-'));
		try {
			fs.writeFileSync(
				path.join(cwd, 'vite.config.ts'),
				`import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		sveltekit({
			files: {
				routes: 'src/pages',
				params: 'src/matchers',
				hooks: {
					server: 'src/server.hooks'
				}
			}
		})
	]
});`
			);

			expect(readKitFileSettings(cwd)).toEqual({
				routesPath: 'src/pages',
				paramsPath: 'src/matchers',
				serverHooksPath: 'src/server.hooks',
				clientHooksPath: 'src/hooks.client',
				universalHooksPath: 'src/hooks'
			});
		} finally {
			fs.rmSync(cwd, { recursive: true, force: true });
		}
	});
});

function withTempProject(files: Record<string, string>, fn: (cwd: string) => Promise<void> | void) {
	return async () => {
		const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-ts7-'));
		try {
			for (const [relativePath, content] of Object.entries(files)) {
				const fullPath = path.join(cwd, relativePath);
				fs.mkdirSync(path.dirname(fullPath), { recursive: true });
				fs.writeFileSync(fullPath, content);
			}
			await fn(cwd);
		} finally {
			fs.rmSync(cwd, { recursive: true, force: true });
		}
	};
}

async function runTasks(cwd: string, tasks: Array<{ run: (opts: any) => Promise<void> | void }>) {
	const allModified = new Set<string>();
	for (const task of tasks) {
		const workspace = await createWorkspace({ cwd, packageManager: 'pnpm' });
		const { sv, finalize } = prepareSvApi(workspace);
		await task.run({ sv, ...workspace });
		for (const file of finalize().modifiedFiles) allModified.add(file.replaceAll('\\', '/'));
	}
	return allModified;
}

describe('package-json task', () => {
	test(
		'bumps TS, SvelteKit 3, svelte, svelte-check and adds @sveltejs/ts-content-mapper',
		withTempProject(
			{
				'package.json': JSON.stringify(
					{
						devDependencies: {
							'@sveltejs/kit': '^3.0.0',
							svelte: '^5.55.0',
							'svelte-check': '^4.7.0',
							typescript: '^6.0.0'
						}
					},
					null,
					'\t'
				)
			},
			async (cwd) => {
				const modified = await runTasks(cwd, [packageJsonTask]);
				expect([...modified]).toEqual(['package.json']);
				expect(JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'))).toEqual({
					devDependencies: {
						'@sveltejs/kit': '^3.5.0',
						'@sveltejs/ts-content-mapper': '^0.2.0',
						svelte: '^5.60.0',
						'svelte-check': '^4.8.0',
						typescript: '^7.1.0'
					}
				});
			}
		)
	);

	test(
		'is a no-op when dependencies are already at or above TS 7 minimums',
		withTempProject(
			{
				'package.json': JSON.stringify(
					{
						devDependencies: {
							'@sveltejs/kit': '^3.6.0',
							'@sveltejs/ts-content-mapper': '^0.3.0',
							svelte: '^5.61.0',
							'svelte-check': '^4.9.0',
							typescript: '^7.2.0'
						}
					},
					null,
					'\t'
				)
			},
			async (cwd) => {
				const modified = await runTasks(cwd, [packageJsonTask]);
				expect([...modified]).toEqual([]);
			}
		)
	);

	test(
		'works in non-SvelteKit projects without adding @sveltejs/kit',
		withTempProject(
			{
				'package.json': JSON.stringify(
					{
						devDependencies: {
							svelte: '^5.55.0',
							'svelte-check': '^4.7.0',
							typescript: '^6.0.0'
						}
					},
					null,
					'\t'
				)
			},
			async (cwd) => {
				await runTasks(cwd, [packageJsonTask]);
				expect(JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'))).toEqual({
					devDependencies: {
						'@sveltejs/ts-content-mapper': '^0.2.0',
						svelte: '^5.60.0',
						'svelte-check': '^4.8.0',
						typescript: '^7.1.0'
					}
				});
			}
		)
	);

	test(
		'respects tsrs without adding typescript and keeps dependencies in their existing section',
		withTempProject(
			{
				'package.json': JSON.stringify(
					{
						dependencies: {
							svelte: '^5.55.0'
						},
						devDependencies: {
							'svelte-check': '^4.7.0',
							tsrs: '^7.1.0'
						}
					},
					null,
					'\t'
				)
			},
			async (cwd) => {
				await runTasks(cwd, [packageJsonTask]);
				expect(JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'))).toEqual({
					dependencies: {
						svelte: '^5.60.0'
					},
					devDependencies: {
						'@sveltejs/ts-content-mapper': '^0.2.0',
						'svelte-check': '^4.8.0',
						tsrs: '^7.1.0'
					}
				});
			}
		)
	);
	test(
		'removes @typescript/native-preview and strips --tsgo flags from svelte-check scripts when unused in code',
		withTempProject(
			{
				'package.json': JSON.stringify(
					{
						scripts: {
							check: 'svelte-kit sync && svelte-check --tsconfig ./tsconfig.json --tsgo',
							'check:exp': 'svelte-check --tsgo-experimental-api --watch',
							other: 'my-tool --tsgo'
						},
						devDependencies: {
							'@typescript/native-preview': '7.0.0-dev.20260707.2',
							svelte: '^5.60.0',
							'svelte-check': '^4.8.0',
							typescript: '^7.1.0',
							'@sveltejs/ts-content-mapper': '^0.2.0'
						}
					},
					null,
					'\t'
				),
				'src/note.ts': `// previously used @typescript/native-preview\nexport const note = '@typescript/native-preview';\n`
			},
			async (cwd) => {
				const modified = await runTasks(cwd, [packageJsonTask]);
				expect([...modified]).toEqual(['package.json']);
				expect(JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'))).toEqual({
					scripts: {
						check: 'svelte-kit sync && svelte-check --tsconfig ./tsconfig.json',
						'check:exp': 'svelte-check --watch',
						other: 'my-tool --tsgo'
					},
					devDependencies: {
						'@sveltejs/ts-content-mapper': '^0.2.0',
						svelte: '^5.60.0',
						'svelte-check': '^4.8.0',
						typescript: '^7.1.0'
					}
				});
			}
		)
	);

	test(
		'keeps @typescript/native-preview and --tsgo flags when explicitly imported in code',
		withTempProject(
			{
				'package.json': JSON.stringify(
					{
						scripts: {
							check: 'svelte-kit sync && svelte-check --tsconfig ./tsconfig.json --tsgo'
						},
						devDependencies: {
							'@sveltejs/ts-content-mapper': '^0.2.0',
							'@typescript/native-preview': '7.0.0-dev.20260707.2',
							svelte: '^5.60.0',
							'svelte-check': '^4.8.0',
							typescript: '^7.1.0'
						}
					},
					null,
					'\t'
				),
				'src/tools/ts.ts': `import ts from '@typescript/native-preview';\nexport const version = ts;\n`
			},
			async (cwd) => {
				const modified = await runTasks(cwd, [packageJsonTask]);
				expect([...modified]).toEqual([]);
				expect(JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'))).toEqual({
					scripts: {
						check: 'svelte-kit sync && svelte-check --tsconfig ./tsconfig.json --tsgo'
					},
					devDependencies: {
						'@sveltejs/ts-content-mapper': '^0.2.0',
						'@typescript/native-preview': '7.0.0-dev.20260707.2',
						svelte: '^5.60.0',
						'svelte-check': '^4.8.0',
						typescript: '^7.1.0'
					}
				});
			}
		)
	);

	test(
		'keeps @typescript/native-preview when dynamically imported or imported from a .svelte file',
		withTempProject(
			{
				'package.json': JSON.stringify(
					{
						scripts: {
							check: 'svelte-check --tsgo-experimental-api'
						},
						devDependencies: {
							'@sveltejs/ts-content-mapper': '^0.2.0',
							'@typescript/native-preview': '7.0.0-dev.20260707.2',
							svelte: '^5.60.0',
							'svelte-check': '^4.8.0',
							typescript: '^7.1.0'
						}
					},
					null,
					'\t'
				),
				'src/App.svelte': `<script lang="ts">\n\tconst mod = import('@typescript/native-preview/package.json');\n</script>\n`
			},
			async (cwd) => {
				const modified = await runTasks(cwd, [packageJsonTask]);
				expect([...modified]).toEqual([]);
			}
		)
	);

	test(
		'removes @typescript/native, adds typescript if missing, and strips --tsgo flags when unused in code',
		withTempProject(
			{
				'package.json': JSON.stringify(
					{
						scripts: {
							check: 'svelte-kit sync && svelte-check --tsconfig ./tsconfig.json --tsgo'
						},
						devDependencies: {
							'@sveltejs/ts-content-mapper': '^0.2.0',
							'@typescript/native': 'npm:typescript@^7.1.0',
							svelte: '^5.60.0',
							'svelte-check': '^4.8.0'
						}
					},
					null,
					'\t'
				)
			},
			async (cwd) => {
				const modified = await runTasks(cwd, [packageJsonTask]);
				expect([...modified]).toEqual(['package.json']);
				expect(JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'))).toEqual({
					scripts: {
						check: 'svelte-kit sync && svelte-check --tsconfig ./tsconfig.json'
					},
					devDependencies: {
						'@sveltejs/ts-content-mapper': '^0.2.0',
						svelte: '^5.60.0',
						'svelte-check': '^4.8.0',
						typescript: '^7.1.0'
					}
				});
			}
		)
	);

	test(
		'keeps @typescript/native and --tsgo flags when explicitly imported in code',
		withTempProject(
			{
				'package.json': JSON.stringify(
					{
						scripts: {
							check: 'svelte-check --tsgo'
						},
						devDependencies: {
							'@sveltejs/ts-content-mapper': '^0.2.0',
							'@typescript/native': 'npm:typescript@^7.1.0',
							svelte: '^5.60.0',
							'svelte-check': '^4.8.0'
						}
					},
					null,
					'\t'
				),
				'src/tools/native.ts': `import * as ts from '@typescript/native';\nexport const version = ts.version;\n`
			},
			async (cwd) => {
				const modified = await runTasks(cwd, [packageJsonTask]);
				expect([...modified]).toEqual([]);
			}
		)
	);

	test('stripTsgoFlagsFromSvelteCheck handles various command shapes', () => {
		expect(stripTsgoFlagsFromSvelteCheck('svelte-check --tsgo')).toBe('svelte-check');
		expect(stripTsgoFlagsFromSvelteCheck('svelte-check --tsgo-experimental-api')).toBe(
			'svelte-check'
		);
		expect(
			stripTsgoFlagsFromSvelteCheck(
				'svelte-kit sync && svelte-check --tsgo --tsconfig ./tsconfig.json'
			)
		).toBe('svelte-kit sync && svelte-check --tsconfig ./tsconfig.json');
		expect(stripTsgoFlagsFromSvelteCheck('svelte-check --tsgo && other --tsgo')).toBe(
			'svelte-check && other --tsgo'
		);
		expect(stripTsgoFlagsFromSvelteCheck('svelte-check --tsgo-other')).toBe(
			'svelte-check --tsgo-other'
		);
	});
});

describe('tsconfig task', () => {
	test.each(['src', 'source'])(
		'anchors mapper globs to nested referenced configs for %s',
		async (src) => {
			await withTempProject(
				{
					'package.json': JSON.stringify({ devDependencies: { '@sveltejs/kit': '^3.5.0' } }),
					'vite.config.js': `import { sveltekit } from '@sveltejs/kit/vite';
export default { plugins: [sveltekit({ files: { src: '${src}' } })] };`,
					'tsconfig.json': JSON.stringify({
						files: [],
						references: [{ path: './config/web.json' }, { path: './config/node.json' }]
					}),
					'config/web.json': JSON.stringify({ include: [`../${src}/**/*.svelte`] }),
					'config/node.json': JSON.stringify({ include: ['../vite.config.js'] })
				},
				async (cwd) => {
					expect(await runTasks(cwd, [tsconfigTask])).toEqual(new Set(['config/web.json']));
					expect(JSON.parse(fs.readFileSync(path.join(cwd, 'config/web.json'), 'utf8'))).toEqual({
						include: [`../${src}/**/*.svelte`],
						contentMappers: [
							{ package: '@sveltejs/ts-content-mapper', include: [`../${src}/**/*`] }
						]
					});
				}
			)();
		}
	);

	test(
		'anchors mapper globs to a parent tsconfig discovered from a nested project',
		withTempProject(
			{
				'tsconfig.json': JSON.stringify({ include: ['app/source'] }),
				'app/package.json': JSON.stringify({ devDependencies: { '@sveltejs/kit': '^3.5.0' } }),
				'app/vite.config.js': `import { sveltekit } from '@sveltejs/kit/vite';
export default { plugins: [sveltekit({ files: { src: 'source' } })] };`
			},
			async (cwd) => {
				expect(await runTasks(path.join(cwd, 'app'), [tsconfigTask])).toEqual(
					new Set(['../tsconfig.json'])
				);
				expect(JSON.parse(fs.readFileSync(path.join(cwd, 'tsconfig.json'), 'utf8'))).toEqual({
					include: ['app/source'],
					contentMappers: [{ package: '@sveltejs/ts-content-mapper', include: ['app/source/**/*'] }]
				});
			}
		)
	);

	test.each(['', '.', './'])('supports the project root as files.src %j', async (src) => {
		await withTempProject(
			{
				'package.json': JSON.stringify({ devDependencies: { '@sveltejs/kit': '^3.5.0' } }),
				'svelte.config.js': `export default { kit: { files: { src: '${src}' } } };`,
				'tsconfig.json': '{}'
			},
			async (cwd) => {
				await runTasks(cwd, [tsconfigTask]);
				expect(JSON.parse(fs.readFileSync(path.join(cwd, 'tsconfig.json'), 'utf8'))).toEqual({
					contentMappers: [{ package: '@sveltejs/ts-content-mapper', include: ['**/*'] }]
				});
			}
		)();
	});

	test.each([
		[
			'svelte.config.js',
			`export default { kit: { files: { src: './source/', routes: 'source/pages' } } };`
		],
		[
			'vite.config.js',
			`import { sveltekit } from '@sveltejs/kit/vite';
const config = { plugins: [sveltekit({ files: { src: './source/', routes: 'source/pages' } })] };
export default config;`
		]
	])('uses the source directory from %s throughout the migration', async (configFile, config) => {
		await withTempProject(
			{
				'package.json': JSON.stringify({ devDependencies: { '@sveltejs/kit': '^3.5.0' } }),
				[configFile]: config,
				'tsconfig.json': JSON.stringify({ extends: '$app/tsconfig', include: ['source'] }),
				'source/pages/+page.ts': 'export function load(event) { return { url: event.url }; }',
				'source/hooks.server.ts':
					'export const handle = async ({ event, resolve }) => resolve(event);',
				'source/hooks.ts': 'export const reroute = ({ url }) => url.pathname;',
				'source/params/id.ts': 'export const match = (param) => Boolean(param);'
			},
			async (cwd) => {
				const tasks = [tsconfigTask, addTypesTask];
				const modified = await runTasks(cwd, tasks);
				expect([...modified].sort()).toEqual([
					'source/hooks.server.ts',
					'source/hooks.ts',
					'source/pages/+page.ts',
					'source/params/id.ts',
					'tsconfig.json'
				]);
				expect(JSON.parse(fs.readFileSync(path.join(cwd, 'tsconfig.json'), 'utf8'))).toEqual({
					extends: '$app/tsconfig',
					include: ['source'],
					contentMappers: [{ package: '@sveltejs/ts-content-mapper', include: ['source/**/*'] }]
				});
				expect(readKitFileSettings(cwd)).toEqual({
					routesPath: 'source/pages',
					paramsPath: 'source/params',
					serverHooksPath: 'source/hooks.server',
					clientHooksPath: 'source/hooks.client',
					universalHooksPath: 'source/hooks'
				});
				expect(await runTasks(cwd, tasks)).toEqual(new Set());
			}
		)();
	});

	test(
		'adds contentMappers to tsconfig.json and jsconfig.json',
		withTempProject(
			{
				'package.json': JSON.stringify({ devDependencies: { svelte: '^5.60.0' } }),
				'jsconfig.json': JSON.stringify(
					{
						extends: '$app/tsconfig',
						compilerOptions: { checkJs: true }
					},
					null,
					'\t'
				)
			},
			async (cwd) => {
				const modified = await runTasks(cwd, [tsconfigTask]);
				expect([...modified]).toEqual(['jsconfig.json']);
				expect(JSON.parse(fs.readFileSync(path.join(cwd, 'jsconfig.json'), 'utf8'))).toEqual({
					extends: '$app/tsconfig',
					compilerOptions: { checkJs: true },
					contentMappers: [
						{
							package: '@sveltejs/ts-content-mapper',
							include: ['src/**/*']
						}
					]
				});
			}
		)
	);

	test(
		'skips when @sveltejs/ts-content-mapper is already configured directly or via local extends',
		withTempProject(
			{
				'package.json': JSON.stringify({ devDependencies: { svelte: '^5.60.0' } }),
				'tsconfig.base.json': JSON.stringify({
					contentMappers: [{ package: '@sveltejs/ts-content-mapper' }]
				}),
				'tsconfig.json': JSON.stringify({
					extends: './tsconfig.base.json',
					compilerOptions: { strict: true }
				})
			},
			async (cwd) => {
				const modified = await runTasks(cwd, [tsconfigTask]);
				expect([...modified]).toEqual([]);
			}
		)
	);

	test(
		'appends to an existing contentMappers array without clobbering other mappers',
		withTempProject(
			{
				'package.json': JSON.stringify({ devDependencies: { svelte: '^5.60.0' } }),
				'tsconfig.json': JSON.stringify(
					{
						compilerOptions: { strict: true },
						contentMappers: [{ package: 'other-content-mapper' }]
					},
					null,
					'\t'
				)
			},
			async (cwd) => {
				await runTasks(cwd, [tsconfigTask]);
				expect(JSON.parse(fs.readFileSync(path.join(cwd, 'tsconfig.json'), 'utf8'))).toEqual({
					compilerOptions: { strict: true },
					contentMappers: [
						{ package: 'other-content-mapper' },
						{ package: '@sveltejs/ts-content-mapper', include: ['src/**/*'] }
					]
				});
			}
		)
	);

	test(
		'updates tsconfig.app.json in a solution-style Vite tsconfig setup',
		withTempProject(
			{
				'package.json': JSON.stringify({ devDependencies: { svelte: '^5.60.0', tsrs: '^7.1.0' } }),
				'tsconfig.json': JSON.stringify(
					{
						files: [],
						references: [{ path: './tsconfig.app.json' }, { path: './tsconfig.node.json' }]
					},
					null,
					'\t'
				),
				'tsconfig.app.json': JSON.stringify(
					{
						compilerOptions: { strict: true },
						include: ['src/**/*.ts', 'src/**/*.svelte']
					},
					null,
					'\t'
				),
				'tsconfig.node.json': JSON.stringify(
					{
						compilerOptions: { strict: true },
						include: ['vite.config.ts']
					},
					null,
					'\t'
				)
			},
			async (cwd) => {
				const modified = await runTasks(cwd, [tsconfigTask]);
				expect([...modified]).toEqual(['tsconfig.app.json']);
				expect(JSON.parse(fs.readFileSync(path.join(cwd, 'tsconfig.app.json'), 'utf8'))).toEqual({
					compilerOptions: { strict: true },
					include: ['src/**/*.ts', 'src/**/*.svelte'],
					contentMappers: [
						{
							package: '@sveltejs/ts-content-mapper',
							extensions: ['.svelte'],
							include: ['src/**/*']
						}
					]
				});
			}
		)
	);

	test(
		'skips solution-style setup when tsconfig.app.json already has contentMappers',
		withTempProject(
			{
				'package.json': JSON.stringify({ devDependencies: { svelte: '^5.60.0' } }),
				'tsconfig.json': JSON.stringify({
					files: [],
					references: [{ path: './tsconfig.app.json' }]
				}),
				'tsconfig.app.json': JSON.stringify({
					include: ['src/**/*.svelte'],
					contentMappers: [{ package: '@sveltejs/ts-content-mapper' }]
				})
			},
			async (cwd) => {
				const modified = await runTasks(cwd, [tsconfigTask]);
				expect([...modified]).toEqual([]);
			}
		)
	);
});

describe('typescript-7 migration setup, collect, and partial runs', () => {
	async function collectTasks(cwd: string) {
		const tasks: TaskWithOptions[] = [];
		await typescript7Migration.collect({
			cwd,
			tasks: { add: (task, options) => tasks.push({ ...task, ...options }) }
		});
		return tasks;
	}

	test(
		'checks migration prerequisites against Yarn catalog versions',
		withTempProject(
			{
				'.yarnrc.yml': `catalogs:\n  framework:\n    '@sveltejs/kit': npm:^2.0.0\n`
			},
			(cwd) => {
				const required: string[] = [];
				typescript7Migration.setup({
					cwd,
					pkg: {
						name: 'app',
						version: '1.0.0',
						dependencies: { '@sveltejs/kit': 'catalog:framework' }
					},
					requires: (id) => required.push(id)
				});
				expect(required).toEqual(['sveltekit-3']);
			}
		)
	);

	test(
		'requires framework migrations for catalog ranges with a zero minimum',
		withTempProject(
			{ 'pnpm-workspace.yaml': `catalog:\n  svelte: '<5'\n  '@sveltejs/kit': '<3'\n` },
			(cwd) => {
				const required: string[] = [];
				typescript7Migration.setup({
					cwd,
					pkg: {
						name: 'app',
						version: '1.0.0',
						dependencies: { svelte: 'catalog:', '@sveltejs/kit': 'catalog:' }
					},
					requires: (id) => required.push(id)
				});
				expect(required).toEqual(['svelte-5', 'sveltekit-3']);
			}
		)
	);

	test(
		'updates Yarn overrides in the nearest config and inherited entries at the root',
		withTempProject(
			{
				'package.json': JSON.stringify({ workspaces: ['packages/*'] }),
				'yarn.lock': '',
				'.yarnrc.yml': 'catalog:\n  svelte: 5.54.0\n  typescript: ^6.0.0\n',
				'packages/.yarnrc.yml': 'catalog:\n  onConflict: extend\n  svelte: 5.58.0\n',
				'packages/app/package.json': JSON.stringify({
					devDependencies: { svelte: 'catalog:', typescript: 'catalog:' }
				})
			},
			async (root) => {
				const cwd = path.join(root, 'packages/app');
				const tasks = await collectTasks(cwd);
				expect(tasks[0].catalogUpdates).toHaveLength(2);
				await runTasks(cwd, tasks);
				expect(fs.readFileSync(path.join(root, '.yarnrc.yml'), 'utf8')).toBe(
					'catalog:\n  svelte: 5.54.0\n  typescript: ^7.1.0\n'
				);
				expect(fs.readFileSync(path.join(root, 'packages/.yarnrc.yml'), 'utf8')).toBe(
					'catalog:\n  onConflict: extend\n  svelte: ^5.60.0\n'
				);
			}
		)
	);

	test(
		'does not fall back to a shared Yarn entry hidden by a local onConflict wrapper',
		withTempProject(
			{
				'package.json': JSON.stringify({ workspaces: ['app'] }),
				'.yarnrc.yml': 'catalog:\n  svelte: ^5.52.0\n',
				'app/package.json': JSON.stringify({ dependencies: { svelte: 'catalog:' } }),
				'app/.yarnrc.yml': 'catalog:\n  onConflict: reset\n  value:\n    svelte: ^4.0.0\n'
			},
			async (root) => {
				await expect(collectTasks(path.join(root, 'app'))).rejects.toThrow('onConflict');
			}
		)
	);

	test(
		'keeps the named Yarn default distinct and preserves registry protocols',
		withTempProject(
			{
				'package.json': JSON.stringify({
					devDependencies: {
						svelte: 'catalog:default',
						typescript: 'catalog:',
						'@sveltejs/kit': 'catalog:'
					}
				}),
				'.yarnrc.yml': `catalog:
  svelte: 5.55.0
  typescript: npm:^6.0.0
  '@sveltejs/kit': npm:^3.5.0
catalogs:
  default:
    svelte: 5.10
`,
				'src/hooks.server.ts': 'export const handle = ({ event, resolve }) => resolve(event);'
			},
			async (cwd) => {
				const tasks = await collectTasks(cwd);
				expect(tasks[0].catalogUpdates?.[0].changes).toContain(
					'svelte (catalog:default): 5.10 → ^5.60.0'
				);
				await runTasks(cwd, tasks);
				const yaml = fs.readFileSync(path.join(cwd, '.yarnrc.yml'), 'utf8');
				expect(yaml).toContain('typescript: npm:^7.1.0');
				expect(yaml).toContain('svelte: 5.55.0');
				expect(yaml).toContain('default:\n    svelte: ^5.60.0');
				expect(fs.readFileSync(path.join(cwd, 'src/hooks.server.ts'), 'utf8')).toContain(
					'@sveltejs/kit/hooks'
				);
			}
		)
	);

	test(
		'updates both Bun default maps and root dependencies, not a leftover pnpm catalog',
		withTempProject(
			{
				'package.json': JSON.stringify({
					packageManager: 'bun@1.4.5',
					workspaces: {
						packages: ['apps/*'],
						catalog: { svelte: '^5.57.0', 'svelte-check': 'beta.1' },
						catalogs: { default: { typescript: '^6.0.0' } }
					},
					dependencies: { svelte: 'catalog:', 'svelte-check': 'catalog:', typescript: 'catalog:' }
				}),
				'pnpm-workspace.yaml': 'catalog: { svelte: ^5.57.0 }\n'
			},
			async (cwd) => {
				const tasks = await collectTasks(cwd);
				await runTasks(cwd, tasks);
				expect(JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'))).toMatchObject({
					workspaces: {
						catalog: { svelte: '^5.60.0', 'svelte-check': 'beta.1' },
						catalogs: { default: { typescript: '^7.1.0' } }
					},
					dependencies: { svelte: 'catalog:', 'svelte-check': 'catalog:', typescript: 'catalog:' },
					devDependencies: { '@sveltejs/ts-content-mapper': '^0.2.0' }
				});
			}
		)
	);

	test(
		'does not edit a top-level Bun catalog shadowed by workspace catalogs',
		withTempProject(
			{
				'package.json': JSON.stringify({
					workspaces: { packages: ['apps/*'], catalog: { typescript: '^6.0.0' } },
					catalog: { svelte: '^5.52.0' },
					dependencies: { svelte: 'catalog:' }
				})
			},
			async (cwd) => {
				await expect(collectTasks(cwd)).rejects.toThrow('Cannot resolve svelte');
			}
		)
	);

	test(
		'overrides outdated inherited catalog dependencies only in the app',
		withTempProject(
			{
				'package.json': JSON.stringify({
					devDependencies: { typescript: 'catalog:', '@sveltejs/kit': 'catalog:' }
				}),
				'pnpm-workspace.yaml': `packages: [app]\ncatalog:\n  typescript: ^6.0.0\n  '@sveltejs/kit': ^2.0.0\n`,
				'app/package.json': JSON.stringify({ devDependencies: { svelte: '^5.60.0' } })
			},
			async (root) => {
				const cwd = path.join(root, 'app');
				expect([...(await runTasks(cwd, [packageJsonTask]))]).toEqual(['package.json']);
				const pkg = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'));
				expect(pkg.devDependencies.typescript).toBe('^7.1.0');
				expect(pkg.devDependencies).not.toHaveProperty('@sveltejs/kit');
			}
		)
	);

	test(
		'does not resolve an outer workspace dependency in a nested Yarn project',
		withTempProject(
			{
				'package.json': JSON.stringify({ devDependencies: { typescript: 'catalog:tools' } }),
				'pnpm-workspace.yaml': 'packages: [app]\ncatalogs:\n  tools:\n    typescript: ^7.1.0\n',
				'example/package.json': JSON.stringify({ devDependencies: { svelte: 'catalog:' } }),
				'example/yarn.lock': '',
				'example/.yarnrc.yml': 'catalog:\n  svelte: ^5.55.0\n'
			},
			async (root) => {
				const cwd = path.join(root, 'example');
				await runTasks(cwd, await collectTasks(cwd));
				const pkg = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'));
				expect(pkg.devDependencies.typescript).toBe('^7.1.0');
				expect(fs.readFileSync(path.join(cwd, '.yarnrc.yml'), 'utf8')).toContain('svelte: ^5.60.0');
			}
		)
	);

	test.each([
		['invalid YAML', 'catalog:\n  svelte: ^5.50.0\n  svelte: ^5.55.0\n'],
		['YAML anchor', 'catalog: &shared\n  svelte: ^5.50.0\ncatalogs:\n  stable: *shared\n'],
		['linked workspace package', 'catalog:\n  svelte: workspace:^5.55.0\n']
	])('only blocks %s when writing the catalog', async (reason, yaml) => {
		await withTempProject(
			{
				'package.json': JSON.stringify({ devDependencies: { svelte: 'catalog:' } }),
				'pnpm-workspace.yaml': yaml
			},
			(cwd) => {
				const options = { cwd, tasks: { add() {} } };
				typescript7Migration.collect({ ...options, listing: true });
				typescript7Migration.collect({ ...options, files: 'tsconfig.json' });
				expect(() => typescript7Migration.collect(options)).toThrow(reason);
			}
		)();
	});

	test('throws when neither svelte nor @sveltejs/kit is in package.json', () => {
		expect(() =>
			typescript7Migration.setup({
				cwd: '.',
				pkg: { name: 'app', version: '0.0.1' },
				requires: () => {}
			})
		).toThrow('svelte');
	});

	test('requires svelte-5 when svelte is below version 5', () => {
		const required: string[] = [];
		typescript7Migration.setup({
			cwd: '.',
			pkg: { name: 'app', version: '0.0.1', devDependencies: { svelte: '^4.2.0' } },
			requires: (id) => required.push(id)
		});
		expect(required).toEqual(['svelte-5']);
	});

	test('requires sveltekit-3 when @sveltejs/kit is below version 3', () => {
		const required: string[] = [];
		typescript7Migration.setup({
			cwd: '.',
			pkg: {
				name: 'app',
				version: '0.0.1',
				devDependencies: { svelte: '^5.55.0', '@sveltejs/kit': '^2.20.0' }
			},
			requires: (id) => required.push(id)
		});
		expect(required).toEqual(['sveltekit-3']);

		const requiredV3: string[] = [];
		typescript7Migration.setup({
			cwd: '.',
			pkg: {
				name: 'app',
				version: '0.0.1',
				devDependencies: { svelte: '^5.55.0', '@sveltejs/kit': '^3.0.0' }
			},
			requires: (id) => requiredV3.push(id)
		});
		expect(requiredV3).toEqual([]);
	});

	test(
		'runs in non-SvelteKit projects without bumping SvelteKit or running add-types',
		withTempProject(
			{
				'package.json': JSON.stringify(
					{
						devDependencies: {
							svelte: '^5.55.0',
							'svelte-check': '^4.7.0',
							typescript: '^6.0.0'
						}
					},
					null,
					'\t'
				),
				'tsconfig.json': JSON.stringify({ compilerOptions: { strict: true } }, null, '\t'),
				'src/routes/+page.ts': `export function load(event) {\n\treturn { event };\n}\n`
			},
			async (cwd) => {
				const tasks = await collectTasks(cwd);
				expect(tasks.map((t) => t.id)).toEqual(['package-json', 'tsconfig']);

				const modified = await runTasks(cwd, tasks);
				expect([...modified].sort()).toEqual(['package.json', 'tsconfig.json']);
				expect(JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'))).toEqual({
					devDependencies: {
						'@sveltejs/ts-content-mapper': '^0.2.0',
						svelte: '^5.60.0',
						'svelte-check': '^4.8.0',
						typescript: '^7.1.0'
					}
				});
				expect(fs.readFileSync(path.join(cwd, 'src/routes/+page.ts'), 'utf8')).toBe(
					`export function load(event) {\n\treturn { event };\n}\n`
				);
			}
		)
	);

	test(
		'runs cleanly when contentMappers is already configured and is idempotent on re-run',
		withTempProject(
			{
				'package.json': JSON.stringify(
					{
						devDependencies: {
							'@sveltejs/kit': '^3.2.0',
							'@sveltejs/ts-content-mapper': '^0.2.0',
							svelte: '^5.60.0',
							'svelte-check': '^4.7.5',
							typescript: '^6.0.3'
						}
					},
					null,
					'\t'
				),
				'tsconfig.json': JSON.stringify(
					{
						extends: '$app/tsconfig',
						contentMappers: [{ package: '@sveltejs/ts-content-mapper', include: ['src/**/*'] }]
					},
					null,
					'\t'
				),
				'src/routes/+page.ts': `export function load({ params }) {\n\treturn { slug: params.slug };\n}\n`
			},
			async (cwd) => {
				const tasks = await collectTasks(cwd);
				expect(tasks.map((t) => t.id)).toEqual(['package-json', 'tsconfig', 'add-types']);

				const firstRun = await runTasks(cwd, tasks);
				expect([...firstRun].sort()).toEqual(['package.json', 'src/routes/+page.ts']);
				expect(JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'))).toEqual({
					devDependencies: {
						'@sveltejs/kit': '^3.5.0',
						'@sveltejs/ts-content-mapper': '^0.2.0',
						svelte: '^5.60.0',
						'svelte-check': '^4.8.0',
						typescript: '^7.1.0'
					}
				});
				expect(fs.readFileSync(path.join(cwd, 'src/routes/+page.ts'), 'utf8')).toContain(
					`import type { PageLoadEvent } from './$types';`
				);

				// Re-running after migration is complete should modify nothing
				const secondRun = await runTasks(cwd, tasks);
				expect([...secondRun]).toEqual([]);
			}
		)
	);
});
