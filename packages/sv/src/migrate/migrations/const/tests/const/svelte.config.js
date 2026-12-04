export default {
	compilerOptions: {
		// `forced.svelte` is put in runes mode, the other components decide for themselves
		runes: ({ filename }) => (filename.endsWith('forced.svelte') ? true : undefined)
	}
};
