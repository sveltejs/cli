<script>
	import { page } from '$app/state';
	import { get } from 'svelte/store';
	import { onMount } from 'svelte';

	let currentPath = get(page).url.pathname;

	onMount(() => {
		return page.subscribe((value) => {
			console.log(value.url.pathname);
		});
	});
</script>

<!-- @migration-task convert `page.subscribe(...)` to a rune (`$derived`/`$effect`) -->
<!-- @migration-task replace `get(page)` - read the value directly (no longer a store) -->
<h1>{page.url.pathname}</h1>
<p>{currentPath}</p>
