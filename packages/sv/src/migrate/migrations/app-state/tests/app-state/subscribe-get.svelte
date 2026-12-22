<script>
	import { page } from '$app/stores';
	import { get } from 'svelte/store';
	import { onMount } from 'svelte';

	let currentPath = get(page).url.pathname;

	onMount(() => {
		return page.subscribe((value) => {
			console.log(value.url.pathname);
		});
	});
</script>

<h1>{$page.url.pathname}</h1>
<p>{currentPath}</p>
