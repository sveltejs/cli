<script>
	let { items, a, b } = $props();
</script>

{#each items as item}
	{const { id, label = 'untitled', ...rest } = $derived(item)}
	{const [first, second] = $derived(item.tags)}
	{const total = ($derived(item.price * item.quantity))}
	{const last = ($derived((a, b)))}
	{const format = $derived((value) => `${value}{}`)}
	{const style = $derived({ color: item.color, content: '}' })}
	{const classes = $derived([
		'item',
		item.active && 'active'
	])}
	{const visible = /* always */ $derived(item.visible)}
	{const selected = $derived(item.selected /* for now */)}
	{const wrapped = ($derived(item.wrapped) /* for now */)}
	{const title = $derived(item.title // TODO translate
	)}

	{#if visible}
		<p {id} class={classes} style:color={style.color} title={format(title)}>
			{label} {first} {second} {total} {last} {selected} {wrapped} {rest.description}
		</p>
	{/if}
{/each}
