import { defineSvelteMigration } from '../svelte.ts';
import useDirectives from './tasks/use.ts';

export default defineSvelteMigration(useDirectives);
