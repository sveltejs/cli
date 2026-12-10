<script lang="ts">
	import Card from './Card.svelte';

	type Box = { width: number; height: number; label?: string; tags?: string[] };
	type Props = { boxes: Box[]; user?: { first: string; last: string }; promise: Promise<number> };

	let { boxes, user, promise }: Props = $props();

	const example = '{@const not = "a tag"}';
</script>

<style lang="scss">
	$accent: red;

	p { color: $accent; }
</style>

<!-- {@const not = 'a tag'} -->
<p title={example}></p>

{#each boxes as box}
	{const area = $derived(box.width * box.height)}
	{const { label = 'untitled', ...rest } = $derived(box)}
	{const [first, second] = $derived(box.tags as string[])}
	{const perimeter: number = $derived((box.width + box.height) * 2)}
	{const lookup = $derived(new Map<string, number>())}
	{const tag = $derived(box.tags![0])}
	{const half = ($derived(area / 2))}
	{const last = ($derived((first, second)))}
	{const format = $derived((value: number) => `${value}{}`)}
	{const style = $derived({ size: area, content: '}' })}
	{const classes = $derived([
		'box',
		area > 10 && 'large'
	])}
	{const   spaced   =   $derived(area)   }
	{const leading = /* why */ $derived(area)}
	{const trailing = $derived(area) /* why */}
	{const wrapped = ($derived(area)) /* why */}
	{const link = $derived(area) /* https://svelte.dev */}
	{const line = $derived(area) // why
	}

	<p class={classes} title={format(perimeter)} style:width="{style.size}px">
		{label} {rest.width} {tag} {lookup.size} {half} {last}
		{spaced} {leading} {trailing} {wrapped} {link} {line}
	</p>
{:else}
	{const message = $derived('no boxes')}
	<p>{message}</p>
{/each}

<ul>
    {#each boxes as box}{const area = $derived(box.width * box.height)}<li>{area}</li>{/each}
</ul>

{#if user}
	{const name = $derived(`${user.first} ${user.last}`)}
	<p>hello {name}</p>
{:else if boxes.length}
	{const count = $derived(boxes.length)}
	<p>{count} boxes</p>
{:else}
	{const fallback = $derived('nothing here')}
	<p>{fallback}</p>
{/if}

{#await promise then value}
	{const doubled = $derived(value * 2)}
	<p>{doubled}</p>
{:catch error}
	{const reason = $derived((error as Error).message)}
	<p>{reason}</p>
{/await}

{#snippet row(box: Box)}
	{const area = $derived(box.width * box.height)}
	<td>{area}</td>
{/snippet}

<Card>
	{const total = $derived(boxes.length)}
	<p>{total}</p>
</Card>

<svelte:boundary>
	{const first = $derived(boxes[0])}
	<p>{first?.width}</p>

	{#snippet failed(error)}
		{const reason = $derived((error as Error).message)}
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
