import { compile } from 'svelte/compiler';
import { expect, test } from 'vitest';
import { migrateUseDirectives } from './tasks/use/migrate.ts';

test.each([
	[
		'<div use:focus></div>',
		`import { fromAction } from 'svelte/attachments';`,
		'fromAction(focus)'
	],
	[
		'<script>\n\t// @ts-nocheck\n\tfunction focus() {}\n</script><div use:focus></div>',
		'// @ts-nocheck\n\timport { fromAction }',
		'fromAction(focus)'
	],
	[
		'<script>let value, input;</script><input bind:value use:mask bind:this={input}>',
		'import { fromAction }',
		'fromAction(mask)'
	],
	[
		'<script module>import * as a from "svelte/attachments";</script><div use:focus></div>',
		'import * as a',
		'a.fromAction(focus)'
	],
	[
		'<script lang="ts">import type { fromAction } from "svelte/attachments";</script><div use:focus></div>',
		'import { fromAction as fromAction2 }',
		'fromAction2(focus)'
	],
	[
		'<script>import { createAttachmentKey } from "svelte/attachments"; const fromAction = 1;</script><div use:focus></div>',
		'import { fromAction as fromAction2, createAttachmentKey }',
		'fromAction2(focus)'
	],
	[
		'<script>import { fromAction } from "svelte/attachments";</script>{#each xs as fromAction}<input use:focus>{/each}',
		'fromAction as fromAction2',
		'fromAction2(focus)'
	],
	[
		'\uFEFF<div use:a={x, y}></div><script>function a() {}</script>',
		'import { fromAction }',
		'fromAction(a, () => (x, y))'
	],
	['<div use:a={x // keep\n}></div>', 'import { fromAction }', 'fromAction(a, () => x // keep\n)']
])('imports a usable helper and produces valid syntax: %s', (source, statement, call) => {
	const { code } = migrateUseDirectives(source);
	expect(code).toContain(statement);
	expect(code).toContain(`{@attach ${call}}`);
	if (code) {
		compile(code, {});
		expect(migrateUseDirectives(code).code).toBe(false);
	}
});

test.each([
	'<script>export let action;</script><div use:action use:action={x}></div>',
	'<script>let { action } = $props();</script><div use:action></div>',
	'{#each actions as action}<div use:action></div>{/each}',
	'<script>const action = $derived.by(() => foo);</script><div use:action></div>',
	'<script lang="ts">const action = $derived(foo) as Action;</script><div use:action></div>',
	'<script>export let enabled; $: action = enabled ? foo : undefined;</script><div use:action></div>',
	'<div use:actions?.foo></div>',
	'<div use:actions.foo-bar></div>'
])('flags dynamic or unusual action names only once: %s', (source) => {
	const { code, migrated } = migrateUseDirectives(source);
	expect(migrated).toBe(false);
	expect(code).toContain('@migration-task');
	expect(code).not.toContain('svelte/attachments');
	if (code) {
		expect(code.replace(/<!-- @migration-task .*? -->/, '')).toBe(source);
		expect(migrateUseDirectives(code).code).toBe(false);
	}
});

test.each([
	['<input use:mask bind:value>', 'order'],
	['<input use:mask on:input={read}>', 'order'],
	['<img src={url} alt="" use:listen>', 'load']
])('flags changes to event handling: %s', (source, reason) => {
	const { code, migrated } = migrateUseDirectives(source);
	expect(migrated).toBe(false);
	expect(code).toContain(reason);
	expect(code).toContain(source);
	if (code) expect(migrateUseDirectives(code).code).toBe(false);
});

test.each(['export let node;', 'let node = 0;'])(
	'keeps legacy updates inside the getter without shadowing the binding: %s',
	(declaration) => {
		const source = `<script>${declaration} function track() {}</script><button use:track={node} onclick={() => node++}>+</button>`;
		const { code } = migrateUseDirectives(source);
		expect(code).toContain('{@attach node2 => fromAction(track, () => node)(node2)}');
		if (code) {
			compile(code, { runes: false });
			expect(migrateUseDirectives(code).code).toBe(false);
		}
	}
);

test('ignores text, comments and existing attachments', () => {
	const source = '<!-- use:foo --><div {@attach foo}>use:foo</div>';
	expect(migrateUseDirectives(source)).toEqual({ code: false, migrated: false });
});

test('migrates stable actions alongside a flagged directive without repeating the comment', () => {
	const source =
		'<script>export let action; function focus() {}</script><div use:action use:focus></div>';
	const { code, migrated } = migrateUseDirectives(source);
	expect(migrated).toBe(true);
	expect(code).toContain('@migration-task');
	expect(code).toContain('<div use:action {@attach fromAction(focus)}></div>');
	if (code) expect(migrateUseDirectives(code).code).toBe(false);
});
