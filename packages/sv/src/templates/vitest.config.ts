import { defineProject } from 'vitest/config';

export default defineProject({
	test: {
		// todo: rename this
		name: 'create',
		include: ['tests/*.ts'],
		retry: 0
	}
});
