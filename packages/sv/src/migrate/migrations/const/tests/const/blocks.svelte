<script>
	import Card from './Card.svelte';

	let { boxes, user, promise } = $props();
</script>

{#each boxes as box}
	{@const area = box.width * box.height}
	<p>{box.width} * {box.height} = {area}</p>
{:else}
	{@const message = 'no boxes'}
	<p>{message}</p>
{/each}

{#if user}
	{@const name = `${user.first} ${user.last}`}
	<p>hello {name}</p>
{:else if boxes.length}
	{@const count = boxes.length}
	<p>{count} boxes</p>
{:else}
	{@const fallback = 'nothing here'}
	<p>{fallback}</p>
{/if}

{#await promise then value}
	{@const doubled = value * 2}
	<p>{doubled}</p>
{:catch error}
	{@const reason = error.message}
	<p>{reason}</p>
{/await}

{#snippet row(box)}
	{@const area = box.width * box.height}
	<td>{area}</td>
{/snippet}

<Card>
	{@const total = boxes.length}
	<p>{total}</p>
</Card>

<svelte:boundary>
	{@const first = boxes[0]}
	<p>{first?.width}</p>

	{#snippet failed(error)}
		{@const reason = error.message}
		<p>{reason}</p>
	{/snippet}
</svelte:boundary>

<table>
	<tbody>
		{#each boxes as box}
			<tr>{@render row(box)}</tr>
		{/each}
	</tbody>
</table>
