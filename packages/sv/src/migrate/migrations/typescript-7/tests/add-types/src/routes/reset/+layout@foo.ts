export const ssr = false;

export const load = ({ url }) => {
	return { path: url.pathname };
};
