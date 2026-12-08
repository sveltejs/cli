import type { Reroute } from '@sveltejs/kit/hooks';

export function reroute({ url }: Parameters<Reroute>[0]): ReturnType<Reroute> {
	return url.pathname;
}
