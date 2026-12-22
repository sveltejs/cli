<script lang="ts">
	import { enhance } from '$app/forms';
	import { focus, tooltip } from './actions';

	let { callback, label } = $props();
	const example = '<div use:focus>';
</script>

<!-- use:enhance -->
<form method="POST" use:enhance></form>
<form method="POST" use:enhance={callback}>
	<input use:focus use:tooltip={{ label: label as string }} />
</form>
<form
	method="POST"
	use:enhance={({ cancel }) => {
		if (!label) cancel();
	}}
></form>
