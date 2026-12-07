import type { PageLoadEvent } from './$types';

export const ssr = true;

export function load(event: PageLoadEvent) {
	return { url: event.url.pathname };
}
