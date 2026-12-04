<script lang="ts">
	type Item = { id: number; price: number | null; tags?: string[] };

	let { items }: { items: Item[] } = $props();
</script>

{#each items as item}
	{const price: number = $derived(item.price ?? 0)}
	{const tags = $derived(item.tags as string[])}
	{const id = $derived(item.id satisfies number)}
	{const lookup = $derived(new Map<string, number>())}
	{const first = $derived(item.tags![0])}
	<p>{price} {tags.length} {id} {lookup.size} {first}</p>
{/each}
