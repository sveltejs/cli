import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { transforms } from '@sveltejs/sv-utils';
import { describe, expect, test } from 'vitest';
import addTypesMigration from './index.ts';
import { readKitFileSettings } from './tasks/add-types.ts';
import {
	addTypesToFile,
	classifyKitFile,
	type KitFileSettings
} from './tasks/add-types/migrate.ts';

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
	test('reads custom kit.files paths from svelte.config.js', () => {
		const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-add-types-'));
		try {
			fs.writeFileSync(
				path.join(cwd, 'svelte.config.js'),
				`export default {
	kit: {
		files: {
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

describe('add-types migration setup', () => {
	test('throws when @sveltejs/kit is not in package.json', () => {
		expect(() =>
			addTypesMigration.setup({
				cwd: '.',
				pkg: { name: 'app', version: '0.0.1' },
				requires: () => {}
			})
		).toThrow('@sveltejs/kit');
	});

	test('accepts @sveltejs/kit in devDependencies or dependencies', () => {
		expect(() =>
			addTypesMigration.setup({
				cwd: '.',
				pkg: { name: 'app', version: '0.0.1', devDependencies: { '@sveltejs/kit': '^2.0.0' } },
				requires: () => {}
			})
		).not.toThrow();

		expect(() =>
			addTypesMigration.setup({
				cwd: '.',
				pkg: { name: 'app', version: '0.0.1', dependencies: { '@sveltejs/kit': '^3.0.0' } },
				requires: () => {}
			})
		).not.toThrow();
	});
});
