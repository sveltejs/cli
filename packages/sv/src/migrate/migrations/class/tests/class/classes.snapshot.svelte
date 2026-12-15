<script lang="ts">
	let { active, enabled, size, classes, props, tag } = $props();
	const example = '<p class:active>';
</script>

<!-- <div class:active> -->
<p class={{ active }}>{example}</p>
<div class={['card', { active, disabled: !enabled }]}></div>
<div class={{ active, 'is-large': size > 2, 'sm:hover': enabled }} id="card"></div>
<div title="example" class={[classes, { active: active as boolean }]}></div>
<div class={{ active }}></div>
<div class={['false', { true: true, ['__proto__']: active }]}></div>
<div class={["a&b it's", { active }]}></div>
<div class={[`size-${(size) ?? ''} \`test\` \${x}`, { active }]}></div>
<div class={[`${(classes) ?? ''}`, { active }]}></div>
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
