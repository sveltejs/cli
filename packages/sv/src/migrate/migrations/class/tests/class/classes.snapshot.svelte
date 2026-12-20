<script lang="ts">
	let { class: Class, active, enabled, size, classes, props, tag } = $props();
	const example = '<p class:active>';
</script>

<!-- <div class:active> -->
<p class={{ active }}>{example}</p>
<div class={['card', { active, disabled: !enabled }]}></div>
<div class={{ active, 'is-large': size > 2, 'sm:hover': enabled }} id="card"></div>
<div title="example" class={[classes, { active: active as boolean }]}></div>
<div class={[Class, { active }]}></div>
<div class={['card', { active }]}
	// toggle selection
></div>
<div class={[`flex p-4
	bg-white \`test\` \${x}`, { hidden: false }]}></div>
<my-button class={{ active }}></my-button>
<div class={{ active }}></div>
<div class={['false', { true: true, ['__proto__']: active }]}></div>
<div class={["a&b it's", { active }]}></div>
<div class={[['size-', size, ' `test` ${x}'].join(''), { active }]}></div>
<div class={[[classes].join(''), { active }]}></div>
<div class={[['item-', enabled ? 'on' : 'off', ' row-', size % 2].join(''), { active }]}></div>
<div class={[['item-', enabled ? size : null].join(''), { active }]}></div>
<!-- @migration-task check how the quoted class renders on the server and client before merging classes --><svelte:element this={tag} class="{classes}" class:active />
<!-- @migration-task check how the quoted class renders on the server and client before merging classes --><svelte:element this={tag} class="{['card', classes]}" class:active />
<svelte:element this={tag} {...props} class={[classes, { active }]} />
<button {...props} class={[classes, { active }]}>Save</button>
<div {...props} class={[['card', classes], { active }]}></div>
<div {...props} class={['false', { active }]}></div>
<div {...props} class={[['size-', size].join(''), { active }]}></div>
<div class={[['card', classes], { active }]}></div>
<div class={[{ card: enabled }, { active }]}></div>
<div class={{ active: /* keep */ (active && enabled), ok: enabled }}></div>
<div class={[classes // keep
, { active: (enabled, active) }]}></div>

{#if enabled}
	<svelte:element this={tag} {...props} class={['button', { active }]}>
		<span
			class={{ active, disabled: !enabled }}
			title={example}
		></span>
	</svelte:element>
{/if}
