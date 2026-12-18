import { expect, it } from 'vitest';
import { isSupported } from '../../common.ts';

it('is `minimum` or newer', () => {
	expect(isSupported('^10.0.0', '10.0.0')).toBe(true);
	expect(isSupported('10.0.1', '10.0.0')).toBe(true);
	expect(isSupported('^11.0.0', '10.0.0')).toBe(true);
});

it('is older than `minimum`', () => {
	expect(isSupported('^9.0.0', '10.0.0')).toBe(false);
	expect(isSupported('9.22.0', '10.0.0')).toBe(false);
});

it('cannot parse the version', () => {
	expect(isSupported('latest', '10.0.0')).toBeUndefined();
	expect(isSupported('workspace:*', '10.0.0')).toBeUndefined();
	expect(isSupported(undefined, '10.0.0')).toBeUndefined();
});
