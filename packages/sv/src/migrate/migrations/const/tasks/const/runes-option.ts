import { loadConfig } from '@sveltejs/load-config';

/**
 * The `runes` compiler option for a component: `true` and `false` force runes mode and legacy mode
 * respectively, `undefined` leaves it to the component.
 */
export type RunesOption = (filename: string) => boolean | undefined;

/**
 * Loads `compilerOptions.runes` from the project's config.
 *
 * The option is often a function of the filename (`sv create` adds one that forces runes mode
 * everywhere but in `node_modules`), so the config has to be loaded rather than read. That needs
 * the project's dependencies to be installed. When the config can't be loaded the option counts as
 * unset, which means that components that aren't using runes are left alone.
 */
export async function loadRunesOption(cwd: string): Promise<RunesOption> {
	// Vite only looks for a config in the root, so don't use one from a parent directory
	const result = await loadConfig(cwd, { traverse: false });
	const runes = result && 'config' in result ? result.config.compilerOptions?.runes : undefined;

	return (filename) => {
		const value: unknown = typeof runes === 'function' ? runes({ filename }) : runes;
		return typeof value === 'boolean' ? value : undefined;
	};
}
