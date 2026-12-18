export const ssr = true;

export function load(event) {
	return { url: event.url.pathname };
}
