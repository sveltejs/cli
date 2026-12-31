<script>
	import { fromAction as adapt } from 'svelte/attachments';
	import { track, actions } from './actions';
	export let items;
</script>

<svelte:window {@attach adapt(track)} />
<div {@attach adapt(track)}></div>
{#each items as item}
	<svelte:element this={item.tag} {@attach adapt(actions.focus.bind(actions))} {@attach node => adapt(track, () => item)(node)} />
	<input {@attach node => adapt(track, () => /* keep */ (item))(node)} disabled>
{/each}
