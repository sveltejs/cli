import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compile } from 'svelte/compiler';
import { expect, test } from 'vitest';
import { prepareSvApi } from '../../../core/engine.ts';
import { createWorkspace } from '../../../core/workspace.ts';
import useDirectives from './tasks/use.ts';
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

test.each([
	["<script>import { enhance } from '$app/forms';</script>", 'use:enhance', 'enhance()'],
	[
		"<script>import { enhance as submit } from '$app/forms'; export let callback;</script>",
		'use:submit={callback}',
		'submit(callback)'
	],
	[
		"<script module>import * as forms from '$app/forms';</script>",
		'use:forms.enhance={a, b}',
		'forms.enhance((a, b))'
	]
])('uses Kit’s attachment without importing an adapter: %s', (script, directive, call) => {
	const source = `${script}\n<form method="POST" ${directive}></form>`;
	const { code } = migrateUseDirectives(source);
	expect(code).toBe(source.replace(directive, `{@attach ${call}}`));
	if (code) {
		compile(code, {});
		expect(migrateUseDirectives(code).code).toBe(false);
	}
});

test.each([
	'<script>function enhance() {}</script>',
	"<script>import { enhance } from './actions';</script>",
	"<script module>import { enhance } from '$app/forms';</script><script>function enhance() {}</script>",
	'<script lang="ts">import type { enhance } from \'$app/forms\';</script>'
])('does not assume an action called enhance comes from Kit: %s', (script) => {
	const { code } = migrateUseDirectives(`${script}<form use:enhance></form>`, () => {
		throw new Error('Should not check Kit for unrelated actions');
	});
	expect(code).toContain('{@attach fromAction(enhance)}');
});

test('does not rewrite a shadowed Kit import', () => {
	const source =
		"<script>import { enhance } from '$app/forms';</script>{#each actions as enhance}<form use:enhance></form>{/each}";
	const { code } = migrateUseDirectives(source);
	expect(code).toContain('@migration-task');
	expect(code).toContain('<form use:enhance>');
});

test.for([
	{ version: '^2.0.0', call: 'fromAction(enhance)' },
	{ version: 'workspace:^3.5.0', call: 'fromAction(enhance)' },
	{ version: 'catalog:', call: 'fromAction(enhance)' },
	{ version: '^3.8.0', peer: '^2.0.0 || ^3.0.0', call: 'fromAction(enhance)' },
	{ version: '^3.8.0', call: 'enhance()' }
])(
	'keeps the Kit dependency when using %o',
	async ({ version, peer, call }, { onTestFinished }) => {
		const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-use-'));
		onTestFinished(() => fs.rmSync(cwd, { recursive: true, force: true }));
		const devDependencies = { svelte: '^5.60.0', '@sveltejs/kit': version };
		const peerDependencies = peer && { '@sveltejs/kit': peer };
		fs.writeFileSync(
			path.join(cwd, 'package.json'),
			JSON.stringify({ devDependencies, peerDependencies })
		);
		if (version === 'catalog:') {
			fs.writeFileSync(
				path.join(cwd, 'pnpm-workspace.yaml'),
				"catalog:\n  '@sveltejs/kit': workspace:^3.5.0\n"
			);
		}
		const file = path.join(cwd, 'Form.svelte');
		fs.writeFileSync(
			file,
			"<script>import { enhance } from '$app/forms';</script><form use:enhance></form>"
		);
		const workspace = await createWorkspace({ cwd, packageManager: 'pnpm' });
		const { sv, finalize } = prepareSvApi(workspace, { deferWrites: useDirectives.deferWrites });
		await useDirectives.run({ ...workspace, sv });
		expect((await finalize()).modifiedFiles).toEqual(new Set(['Form.svelte']));
		expect(fs.readFileSync(file, 'utf8')).toContain(`{@attach ${call}}`);
	}
);
