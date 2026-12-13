export type MaybePromise<T> = Promise<T> | T;

export type Prettify<T> = { [K in keyof T]: T[K] } & unknown;
