/**
 * @type {import('./$types').EntryGenerator}
 */
export function entries() {
	return [{ id: '1' }];
}

/**
 * @type {import('./$types').RequestHandler}
 */
export async function GET({ url }) {
	return new Response(url.pathname);
}

/**
 * @type {import('./$types').RequestHandler}
 */
export const POST = async ({ request }) => {
	return new Response(await request.text());
};
