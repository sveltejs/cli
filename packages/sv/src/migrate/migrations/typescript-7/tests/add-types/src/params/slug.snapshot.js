/**
 * @type {(param: string) => boolean}
 */
export function match(param) {
	return (/^[a-z]+$/).test(param);
}
