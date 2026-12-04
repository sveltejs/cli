<script>
	let { items, a, b } = $props();
</script>

{#each items as item}
	{@const { id, label = 'untitled', ...rest } = item}
	{@const [first, second] = item.tags}
	{@const total = (item.price * item.quantity)}
	{@const last = (a, b)}
	{@const format = (value) => `${value}{}`}
	{@const style = { color: item.color, content: '}' }}
	{@const classes = [
		'item',
		item.active && 'active'
	]}
	{@const visible = /* always */ item.visible}
	{@const selected = item.selected /* for now */}
	{@const wrapped = (item.wrapped) /* for now */}
	{@const title = item.title // TODO translate
	}

	{#if visible}
		<p {id} class={classes} style:color={style.color} title={format(title)}>
			{label} {first} {second} {total} {last} {selected} {wrapped} {rest.description}
		</p>
	{/if}
{/each}
