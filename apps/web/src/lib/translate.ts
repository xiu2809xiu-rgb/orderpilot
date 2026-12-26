/**
 * A function that translates a key, as a helper outside a component takes it:
 * the `t` of any namespace fits. i18next 27 types `t` with one argument list
 * per form, and `(key, options?) => string` fits none of them, because its
 * options may be undefined. These two forms do, so a helper passes options
 * only when it has them.
 */
export type Translate = (
  ...args: [key: string] | [key: string, options: Record<string, unknown>]
) => string;
