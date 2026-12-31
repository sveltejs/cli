import * as Walker from 'zimmerframe';
import type { SvelteConfigLocation } from '../../svelte-config.ts';
import type { AstTypes } from '../index.ts';
import * as array from './array.ts';
import * as exports from './exports.ts';
import * as functions from './function.ts';
import * as imports from './imports.ts';
import * as object from './object.ts';
import * as vite from './vite.ts';

/**
 * Where the svelte/kit config lives:
 * - `svelte`: a `svelte.config.{js,ts}` with `export default { ...svelteOptions, kit: { ...kitOptions } }`
 * - `vite`: a Vite config with the config passed to `sveltekit(...)` or standalone `svelte(...)`
 *
 * In the `sveltekit()` shape kit options are flattened onto the same object as the svelte options
 * (it accepts `KitConfig & SvelteConfig`), which is why `config` and `kit` point at the same
 * object expression there.
 */
export type SvelteConfigKind = 'svelte' | 'vite';

/** Does the program have a default export? (used to detect a `svelte.config` config). */
export function hasDefaultExport(ast: AstTypes.Program): boolean {
	return ast.body.some((node) => node.type === 'ExportDefaultDeclaration');
}

/**
 * Resolves the local name `sveltekit` is imported as from `@sveltejs/kit/vite`, honouring aliases
 * (e.g. `import { sveltekit as youhou } from '@sveltejs/kit/vite'` -> `youhou`).
 * Returns `'sveltekit'` when no such import is found.
 */
function sveltekitLocalName(ast: AstTypes.Program): string {
	return (
		imports
			.bindings(ast, { from: '@sveltejs/kit/vite', name: 'sveltekit' })
			.find((binding) => !binding.isType)?.local ?? 'sveltekit'
	);
}

function findNamedCall(root: AstTypes.Node, name: string): AstTypes.CallExpression | undefined {
	let call: AstTypes.CallExpression | undefined;
	Walker.walk(root, null, {
		CallExpression(node, { next }) {
			if (node.callee.type === 'Identifier' && node.callee.name === name) call ??= node;
			next();
		}
	});
	return call;
}

/** Look outside the exported plugins only if no other plugin already identified the config. */
export function findSveltekitCall(
	ast: AstTypes.Program,
	pluginsOnly = false
): AstTypes.CallExpression | undefined {
	const name = sveltekitLocalName(ast);
	return pluginsOnly ? findPluginCall(ast, name) : findNamedCall(ast as AstTypes.Node, name);
}

/** Unwraps `... satisfies T` / `... as T` and asserts the result is an object literal. */
function asObjectExpression(value: AstTypes.Expression): AstTypes.ObjectExpression {
	let node: AstTypes.Expression = value;
	while (node.type === 'TSSatisfiesExpression' || node.type === 'TSAsExpression') {
		node = node.expression;
	}
	if (node.type !== 'ObjectExpression') {
		throw new Error('Expected the svelte config to be an object literal');
	}
	return node;
}

/** Prefer calls in the exported plugins over stray calls elsewhere in the file. */
function findPluginCall(ast: AstTypes.Program, name: string): AstTypes.CallExpression | undefined {
	const config = vite.findConfig(ast);
	if (!config || !object.findProperty(config, { name: 'plugins' })) return;
	const plugins = vite.configProperty(ast, config, { name: 'plugins', fallback: array.create() });
	if (plugins?.type === 'ArrayExpression') return findNamedCall(plugins, name);
}

/** Unlike `sveltekit`, `svelte` is too generic to match without a value import. */
export function findStandaloneCall(ast: AstTypes.Program): AstTypes.CallExpression | undefined {
	const binding = imports
		.bindings(ast, { from: '@sveltejs/vite-plugin-svelte', name: 'svelte' })
		.find((binding) => !binding.isType);
	if (binding) return findPluginCall(ast, binding.local);
}

/** Find the Kit plugin, scaffolding one only on the fallback path from `edit`. */
function getSveltekitCall(ast: AstTypes.Program): AstTypes.CallExpression {
	let call = findSveltekitCall(ast, true);
	// fall back to a broad search (e.g. plugins assembled via a variable or spread)
	call ??= findSveltekitCall(ast);
	// no call at all: scaffold one (the empty-`vite.config.js` fallback path from `edit`)
	if (!call) {
		imports.addNamed(ast, { imports: ['sveltekit'], from: '@sveltejs/kit/vite' });
		vite.addPlugin(ast, { code: 'sveltekit()' });
		call = findSveltekitCall(ast);
	}
	if (!call) {
		throw new Error('Unable to find a `sveltekit()` plugin call in the vite config');
	}

	return call;
}

/**
 * Resolves the svelte-level config object (the "root"):
 * - `svelte`: the default-exported object (created on demand if missing).
 * - `vite`: the object passed to `sveltekit(...)` or `svelte(...)`.
 */
export function getConfigRoot(
	ast: AstTypes.Program,
	location: SvelteConfigLocation
): AstTypes.ObjectExpression {
	if (location.kind === 'svelte') {
		const { value } = exports.createDefault(ast, { fallback: object.create({}) });
		return asObjectExpression(value);
	}
	const call = location.standalone ? findStandaloneCall(ast) : getSveltekitCall(ast);
	if (!call) throw new Error('Unable to find a `svelte()` plugin call in the vite config');
	const arg = functions.getArgument<AstTypes.Expression>(call, {
		index: 0,
		fallback: object.create({})
	});
	return asObjectExpression(arg);
}

/**
 * Resolves the kit-level config object from the root (created on demand if missing):
 * - `svelte`: the nested `kit` object.
 * - `vite`: the root for `sveltekit()` and an empty object for `svelte()`.
 */
export function getKitObject(
	root: AstTypes.ObjectExpression,
	location: SvelteConfigLocation
): AstTypes.ObjectExpression {
	// A standalone plugin has no Kit options. Never attach a `kit` property to it.
	if (location.standalone) return object.create({});
	if (location.kind === 'vite') return root;
	return object.property(root, { name: 'kit', fallback: object.create({}) });
}
