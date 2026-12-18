<script lang="ts">
	let { class: Class, active, enabled, size, classes, props, tag } = $props();
	const example = '<p class:active>';
</script>

<!-- <div class:active> -->
<p class:active>{example}</p>
<div class="card" class:active class:disabled={!enabled}></div>
<div class:active={active} id="card" class:is-large={size > 2} class:sm:hover={enabled}></div>
<div class:active={active as boolean} title="example" class={classes}></div>
<div {Class} class:active></div>
<div class="card"
	// toggle selection
	class:active></div>
<div class="flex p-4
	bg-white `test` &#36;&#123;x}" class:hidden={false}></div>
<my-button class:active></my-button>
<div class="" class:active></div>
<div class={false} class:true={true} class:__proto__={active}></div>
<div class='a&amp;b it&apos;s' class:active></div>
<div class="size-{size} `test` &#36;&#123;x}" class:active></div>
<div class="{classes}" class:active></div>
<div class="item-{enabled ? 'on' : 'off'} row-{size % 2}" class:active></div>
<div class="item-{enabled ? size : null}" class:active></div>
<svelte:element this={tag} class="{classes}" class:active />
<svelte:element this={tag} class="{['card', classes]}" class:active />
<svelte:element this={tag} {...props} class="{classes}" class:active />
<button {...props} class="{classes}" class:active>Save</button>
<div {...props} class="{['card', classes]}" class:active></div>
<div {...props} class="{false}" class:active></div>
<div {...props} class="size-{size}" class:active></div>
<div class={['card', classes]} class:active></div>
<div class={{ card: enabled }} class:active></div>
<div class:active={/* keep */ (active && enabled)} class:ok="{enabled}"></div>
<div class:active={enabled, active} class={classes // keep
}></div>

{#if enabled}
	<svelte:element this={tag} class:active {...props} class="button">
		<span
			class:active
			title={example}
			class:disabled={!enabled}
		></span>
	</svelte:element>
{/if}
