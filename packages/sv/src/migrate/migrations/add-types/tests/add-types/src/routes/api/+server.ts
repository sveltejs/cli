export const prerender = 'auto';
export const trailingSlash = 'ignore';

export async function entries() {
	return [{ id: '1' }];
}

export async function GET(event) {
	return new Response(event.url.pathname);
}

export function POST({ request }) {
	return request.text().then((body) => new Response(body));
}

export const DELETE = async ({ params }) => {
	return new Response(params.id);
};

export async function QUERY(event) {
	return new Response(event.url.search);
}

export const fallback = (event) => {
	return new Response(event.request.method, { status: 405 });
};
