import type { PageServerLoadEvent, Actions } from './$types';
import { fail } from '@sveltejs/kit';

export const load = async ({ cookies }: PageServerLoadEvent) => {
	return { session: cookies.get('session') };
};

export const actions = {
	default: async ({ request }) => {
		const data = await request.formData();
		if (!data.get('name')) {
			return fail(400, { missing: true });
		}
		return { success: true };
	}
} satisfies Actions;
