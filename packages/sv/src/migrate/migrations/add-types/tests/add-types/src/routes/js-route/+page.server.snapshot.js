/**
 * @satisfies {import('./$types').PageServerLoad}
 */
export const load = async ({ cookies }) => {
	return { session: cookies.get('session') };
};

/**
 * @satisfies {import('./$types').Actions}
 */
export const actions = {
	default: async ({ request }) => {
		const data = await request.formData();
		return { ok: Boolean(data.get('name')) };
	}
};
