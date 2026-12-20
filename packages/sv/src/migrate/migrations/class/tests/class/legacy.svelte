<script>
	export let active = false;
	export let props = {};
</script>

<div class:active>
	<button {...props} class:active class:disabled={!active}>button</button>
	<div class="card" {...props} class:active></div>
	<div class="card active" class:active></div>
	<div class={['card', { active: true }]} class:active></div>
	<div class={active ? 'active' : ''} class:active></div>
</div>
