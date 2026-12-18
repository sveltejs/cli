import type { Actions, PageServerLoad, PageServerLoadEvent } from './$types';

export const prerender: boolean | 'auto' = true;
export const ssr: boolean = true;

export function load(event: PageServerLoadEvent) {
	return { path: event.url.pathname };
}

export const actions = {
	default: async () => ({ ok: true })
} satisfies Actions;

export const _unused: PageServerLoad = () => ({});
