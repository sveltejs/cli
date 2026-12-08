import type { EntryGenerator, RequestEvent, RequestHandler } from './$types';

export const prerender = 'auto';
export const trailingSlash = 'ignore';

export async function entries(): Promise<Awaited<ReturnType<EntryGenerator>>> {
	return [{ id: '1' }];
}

export async function GET(event: RequestEvent): Promise<Response> {
	return new Response(event.url.pathname);
}

export function POST({ request }: RequestEvent): Response | Promise<Response> {
	return request.text().then((body) => new Response(body));
}

export const DELETE: RequestHandler = async ({ params }) => {
	return new Response(params.id);
};

export async function QUERY(event: RequestEvent): Promise<Response> {
	return new Response(event.url.search);
}

export const fallback: RequestHandler = (event) => {
	return new Response(event.request.method, { status: 405 });
};
