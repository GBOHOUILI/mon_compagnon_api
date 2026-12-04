/** Injected wherever time decides an outcome, so tests can move it. */
export const CLOCK = Symbol('CLOCK');
export type Clock = () => Date;
