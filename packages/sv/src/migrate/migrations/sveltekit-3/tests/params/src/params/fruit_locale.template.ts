import { fruits, type Fruit as AllowedFruit } from '../lib/fruits.js';
import { type Locale } from '../lib/locale.js';

export function match(param: string): param is `${AllowedFruit}-${Locale}` {
	return fruits.some((fruit) => param === `${fruit}-en`);
}
