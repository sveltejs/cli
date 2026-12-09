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
	{@const area = box.width * box.height}
	{@const { label = 'untitled', ...rest } = box}
	{@const [first, second] = box.tags as string[]}
	{@const perimeter: number = (box.width + box.height) * 2}
	{@const lookup = new Map<string, number>()}
	{@const tag = box.tags![0]}
	{@const half = (area / 2)}
	{@const last = (first, second)}
	{@const format = (value: number) => `${value}{}`}
	{@const style = { size: area, content: '}' }}
	{@const classes = [
		'box',
		area > 10 && 'large'
	]}
	{@const   spaced   =   area   }
	{@const leading = /* why */ area}
	{@const trailing = area /* why */}
	{@const wrapped = (area) /* why */}
	{@const link = area /* https://svelte.dev */}
	{@const line = area // why
	}

	<p class={classes} title={format(perimeter)} style:width="{style.size}px">
		{label} {rest.width} {tag} {lookup.size} {half} {last}
		{spaced} {leading} {trailing} {wrapped} {link} {line}
	</p>
{:else}
	{@const message = 'no boxes'}
	<p>{message}</p>
{/each}

<ul>
    {#each boxes as box}{@const area = box.width * box.height}<li>{area}</li>{/each}
</ul>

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
	{@const reason = (error as Error).message}
	<p>{reason}</p>
{/await}

{#snippet row(box: Box)}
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
		{@const reason = (error as Error).message}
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
