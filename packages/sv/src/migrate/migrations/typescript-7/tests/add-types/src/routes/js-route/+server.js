export function entries() {
	return [{ id: '1' }];
}

export async function GET({ url }) {
	return new Response(url.pathname);
}

export const POST = async ({ request }) => {
	return new Response(await request.text());
};
