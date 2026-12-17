import type { LayoutLoad } from './$types';
import { createLoad } from '$lib/load';

export const load = createLoad() satisfies LayoutLoad;

export function entries() {
	return [];
}
