<script>
	import component from '#lib/component.svelte';
	import file from '#lib/file.js';
	import ts from '#lib/ts.ts';
	import index from '#lib/index/index.js';
	import alreadySpecifier from '#lib/alreadySpecifier.js';
	import { library } from '$library';
	import sameLineFile from '#lib/file.js'; import sameLineTs from "#lib/ts.ts";
</script>

<svelte:component this={component} />

<style>
	div {
		background-image: url("#lib/example.jpg");
		background: url("#lib/ts");
		background-image: url("#lib/a.jpg"), url('#lib/b.jpg'), url("#lib/c.jpg");
	}
</style>
