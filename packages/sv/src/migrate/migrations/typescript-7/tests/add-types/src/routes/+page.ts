export const prerender = true;
export const trailingSlash = 'always';
export const ssr = false;
export const csr = true;

export const entries = () => [{ slug: 'hello' }];

export function load({ params }) {
	return { slug: params.slug };
}
