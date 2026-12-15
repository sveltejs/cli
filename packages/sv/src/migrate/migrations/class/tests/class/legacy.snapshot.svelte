<script>
	export let active = false;
	export let props = {};
</script>

<div class={{ active }}>
	<!-- @migration-task merge the spread class value with the class: directives -->
	<button {...props} class:active class:disabled={!active}>button</button>
	<!-- @migration-task merge the spread class value with the class: directives -->
	<div class="card" {...props} class:active></div>
	<!-- @migration-task resolve overlapping classes before replacing the class: directives -->
	<div class="card active" class:active></div>
	<!-- @migration-task resolve overlapping classes before replacing the class: directives -->
	<div class={['card', { active: true }]} class:active></div>
	<!-- @migration-task resolve overlapping classes before replacing the class: directives -->
	<div class={active ? 'active' : ''} class:active></div>
</div>
