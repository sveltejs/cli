import type { Handle, HandleServerError, HandleFetch } from '@sveltejs/kit/hooks';

export const handle: Handle = async ({ event, resolve }) => {
	return resolve(event);
};

export function handleError({ error }: Parameters<HandleServerError>[0]): ReturnType<HandleServerError> {
	console.error(error);
	return { message: 'Internal Error' };
}

export async function handleFetch({ request, fetch }: Parameters<HandleFetch>[0]): Promise<Awaited<ReturnType<HandleFetch>>> {
	return fetch(request);
}
