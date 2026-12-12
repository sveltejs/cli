export const handle = async ({ event, resolve }) => {
	return resolve(event);
};

export function handleError({ error }) {
	console.error(error);
	return { message: 'Internal Error' };
}

export async function handleFetch({ request, fetch }) {
	return fetch(request);
}
