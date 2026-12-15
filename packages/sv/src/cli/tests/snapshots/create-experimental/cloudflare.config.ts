import { defineConfig, bindings } from 'cf/config';

export default defineConfig({
	worker: {
		name: 'create-experimental',
		compatibilityDate: '2020-01-01',
		env: {
			ORIGIN: bindings.secret(),
			BETTER_AUTH_SECRET: bindings.secret(),
			GITHUB_CLIENT_ID: bindings.secret(),
			GITHUB_CLIENT_SECRET: bindings.secret()
		}
	}
});
