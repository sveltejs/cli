<script>
	import { fromAction as adapt } from 'svelte/attachments';
	import { track, actions } from './actions';
	export let items;
</script>

<svelte:window use:track />
<div {@attach adapt(track)}></div>
{#each items as item}
	<svelte:element this={item.tag} use:actions.focus use:track={item} />
	<input use:track="{ /* keep */ (item) }"disabled>
{/each}
