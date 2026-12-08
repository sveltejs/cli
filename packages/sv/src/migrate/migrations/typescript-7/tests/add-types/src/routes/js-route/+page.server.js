export const load = async ({ cookies }) => {
	return { session: cookies.get('session') };
};

export const actions = {
	default: async ({ request }) => {
		const data = await request.formData();
		return { ok: Boolean(data.get('name')) };
	}
};
