import type { LayoutLoadEvent } from './$types';

export const ssr = false;

export const load = ({ url }: LayoutLoadEvent) => {
	return { path: url.pathname };
};
