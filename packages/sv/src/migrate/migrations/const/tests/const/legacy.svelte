<svelte:options runes={false} />

<script>
	export let boxes;
</script>

{#each boxes as box}
	{@const area = box.width * box.height}
	<p>{area}</p>
{/each}
