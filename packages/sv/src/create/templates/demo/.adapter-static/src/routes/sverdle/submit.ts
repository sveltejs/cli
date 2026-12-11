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
 * Play the move in the browser instead of sending the form to a server
 * @param {(valid: boolean) => void} onresult called with whether the guess was a valid word
 * @returns {import('$app/forms').SubmitFunction}
 */
export function submit(onresult: (valid: boolean) => void): SubmitFunction {
	return ({ action, formData, cancel }) => {
		cancel();

		if (action.search === '?/restart') {
			game = new Game();
			write(null);
		} else {
			const guess = /** @type {string[]} */ (formData.getAll('guess') as string[]);
			const valid = current().enter(guess);
			onresult(valid);
			if (!valid) return;

			write(current().toString());
		}

		invalidateAll();
	};
}
