<script lang="ts">
	type Item = { id: number; price: number | null; tags?: string[] };

	let { items }: { items: Item[] } = $props();
</script>

{#each items as item}
	{@const price: number = item.price ?? 0}
	{@const tags = item.tags as string[]}
	{@const id = item.id satisfies number}
	{@const lookup = new Map<string, number>()}
	{@const first = item.tags![0]}
	<p>{price} {tags.length} {id} {lookup.size} {first}</p>
{/each}
