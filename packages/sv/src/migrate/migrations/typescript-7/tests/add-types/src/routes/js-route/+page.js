export const prerender = true;
export const ssr = false;

export function load(event) {
	return { path: event.url.pathname };
}
