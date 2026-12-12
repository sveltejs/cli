import type { PageLoadEvent, EntryGenerator } from './$types';

export const prerender = true;
export const trailingSlash = 'always';
export const ssr = false;
export const csr = true;
export const entries: EntryGenerator = () => [{ slug: 'hello' }];

export function load({ params }: PageLoadEvent) {
	return { slug: params.slug };
}
