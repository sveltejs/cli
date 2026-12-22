<script lang="ts">
	import { fromAction } from 'svelte/attachments';
	import { enhance } from '$app/forms';
	import { focus, tooltip } from './actions';

	let { callback, label } = $props();
	const example = '<div use:focus>';
</script>

<!-- use:enhance -->
<form method="POST" {@attach fromAction(enhance)}></form>
<form method="POST" {@attach fromAction(enhance, () => callback)}>
	<input {@attach fromAction(focus)} {@attach fromAction(tooltip, () => ({ label: label as string }))} />
</form>
<form
	method="POST"
	{@attach fromAction(enhance, () => (({ cancel }) => {
		if (!label) cancel();
	}))}
></form>
