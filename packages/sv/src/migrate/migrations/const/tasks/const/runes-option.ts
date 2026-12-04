import vm from 'node:vm';
import { js, loadFile, svelteConfig } from '@sveltejs/sv-utils';

/**
 * The `runes` compiler option for a component: `true` and `false` force runes mode and legacy mode
 * respectively, `undefined` leaves it to the component.
 */
export type RunesOption = (filename: string) => boolean | undefined;

/**
 * Reads `compilerOptions.runes` from the project's config.
 *
 * The option is often a function of the filename (`sv create` adds one that forces runes mode
 * everywhere but in `node_modules`), so it is evaluated, on its own and in an empty context.
 * When that fails, for example because the option uses something else from the config file, it
 * counts as unset. Components that aren't using runes are then left alone.
 */
export function readRunesOption(cwd: string): RunesOption {
	const source = findRunesOption(cwd);
	if (source === undefined) return () => undefined;

	let option: unknown;
	try {
		option = vm.runInNewContext(`(${source})`, {}, { timeout: 1000 });
	} catch {
		return () => undefined;
	}

	return (filename) => {
		let result = option;

		if (typeof option === 'function') {
			try {
				result = option({ filename });
			} catch {
				return undefined;
			}
		}

		return typeof result === 'boolean' ? result : undefined;
	};
}

/** The source of the `compilerOptions.runes` option, if the project sets it. */
function findRunesOption(cwd: string): string | undefined {
	let config;
	try {
		config = svelteConfig.read(cwd);
	} catch {
		// not a config we can read
	}
	if (!config) return;

	const compilerOptions = js.object.findProperty(config.config, { name: 'compilerOptions' });
	if (compilerOptions?.value.type !== 'ObjectExpression') return;

	const runes = js.object.findProperty(compilerOptions.value, { name: 'runes' });
	if (!runes) return;

	// positions are optional in the types, but parsed nodes always have them.
	// They start at the program rather than at zero
	const offset = config.ast.start!;
	const source = loadFile(cwd, config.location.path).slice(
		runes.value.start! - offset,
		runes.value.end! - offset
	);

	// `runes({ filename }) {...}` is a function without the keyword
	return runes.method ? `function ${source}` : source;
}
