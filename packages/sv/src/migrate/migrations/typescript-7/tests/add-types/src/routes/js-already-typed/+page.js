/** @param {import('./$types').PageLoadEvent} event */
export function load(event) {
	return { path: event.url.pathname };
}
