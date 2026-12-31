import type { SubmitFunction } from '$app/forms';
import { invalidateAll } from '$app/navigation';
import { Game } from './game.ts';

const STORAGE_KEY = 'sverdle';

/** @type {Game | undefined} */
let game: Game | undefined;

/**
 * The game in progress, restored from the player's saved game if there is one
 */
export function current() {
	return (game ??= new Game(read()));
}

function read() {
	try {
		return localStorage.getItem(STORAGE_KEY) ?? undefined;
	} catch {
		// localStorage throws when the browser blocks site data
		return undefined;
	}
}

/**
 * @param {string | null} value
 */
function write(value: string | null) {
	try {
		if (value === null) localStorage.removeItem(STORAGE_KEY);
		else localStorage.setItem(STORAGE_KEY, value);
	} catch {
		// play on without saving
	}
}

/**
 * These stand in for the form actions a server would run.
 * Each returns true if the move was valid, false otherwise
 * @type {Record<string, (formData: FormData) => boolean>}
 */
const actions: Record<string, (formData: FormData) => boolean> = {
	/**
	 * Modify game state in reaction to a guessed word
	 */
	enter(formData) {
		const guess = /** @type {string[]} */ (formData.getAll('guess') as string[]);
		const valid = current().enter(guess);
		if (valid) write(current().toString());

		return valid;
	},

	restart() {
		game = new Game();
		write(null);

		return true;
	}
};

/**
 * Stands in for `enhance` from `$app/forms`. There is no server to send
 * the form to, so its action runs in the browser instead
 * @param {HTMLFormElement} form
 * @param {import('$app/forms').SubmitFunction} submit
 */
export function enhance(form: HTMLFormElement, submit: SubmitFunction) {
	/**
	 * @param {SubmitEvent} event
	 */
	async function onsubmit(event: SubmitEvent) {
		event.preventDefault();

		const submitter = /** @type {HTMLButtonElement | null} */ (
			event.submitter as HTMLButtonElement | null
		);
		const input = {
			action: new URL(submitter?.hasAttribute('formaction') ? submitter.formAction : form.action),
			formData: new FormData(form),
			formElement: form
		};

		const callback = await submit({
			...input,
			submitter,
			controller: new AbortController(),
			cancel: () => {}
		});

		const name = input.action.search.replace('?/', '');
		const valid = actions[name](input.formData);

		await callback?.({
			...input,
			result: {
				type: valid ? 'success' : 'failure',
				status: valid ? 200 : 400,
				location: input.action.pathname
			},
			update: () => invalidateAll()
		});
	}

	form.addEventListener('submit', onsubmit);

	return {
		destroy() {
			form.removeEventListener('submit', onsubmit);
		}
	};
}
