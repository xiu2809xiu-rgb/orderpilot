import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useLayoutEffect, useRef } from "react";
import {
  useForm,
  type DefaultValues,
  type FieldErrors,
  type FieldPath,
  type FieldValues,
  type Resolver,
  type UseFormReturn,
} from "react-hook-form";
import type { z } from "zod";
import { errorLeaves, type ErrorLeaf } from "./formErrors";

interface ZodFormOptions<T extends FieldValues, O> {
  /** Lives in `packages/shared` when the API checks the same thing. */
  schema: z.ZodType<O, T>;
  defaultValues: DefaultValues<T>;
  /**
   * Tidies the values before the schema reads them, such as leaving out a
   * blank line nobody typed in. It must only drop what it can name: the paths
   * of every error are those of the values as typed.
   */
  prepare?: (values: T) => T;
}

/** Errors the schema raised, as opposed to the server's or a lookup's own. */
const FROM_SCHEMA = (type: string) => type !== "server" && type !== "lookup";

/** The errors that a change of `name` may have mended: the schema's own, of any other field. */
function mayBeMended<T extends FieldValues>(
  errors: FieldErrors<T>,
  name: string,
): ErrorLeaf[] {
  return errorLeaves(errors).filter(
    (leaf) =>
      FROM_SCHEMA(leaf.type) &&
      leaf.path !== name &&
      leaf.path !== "root" &&
      !leaf.path.startsWith("root."),
  );
}

/** One error as it reads on the form. A list with rows holds its own at `lines.root`. */
const asRead = (leaf: ErrorLeaf) =>
  `${leaf.path.replace(/\.root$/, "")} ${leaf.message}`;

/**
 * A form checked by a zod schema, field by field: a field is checked when the
 * person leaves it, then again on each change until it is right. A field that
 * shows an error is also checked again when any other field changes, so an
 * error that came from a rule across two fields clears as soon as the other
 * one is corrected.
 */
export function useZodForm<T extends FieldValues, O = T>({
  schema,
  defaultValues,
  prepare,
}: ZodFormOptions<T, O>): UseFormReturn<T, unknown, O> {
  const check = zodResolver(schema);
  const resolver: Resolver<T, unknown, O> = prepare
    ? (values, context, options) => check(prepare(values), context, options)
    : check;
  const form = useForm<T, unknown, O>({
    resolver,
    defaultValues,
    mode: "onTouched",
    reValidateMode: "onChange",
  });
  const errors = useRef<FieldErrors<T>>({});
  const ask = useRef(resolver);
  useLayoutEffect(() => {
    ask.current = resolver;
  });

  useEffect(() => {
    const stopErrors = form.subscribe({
      formState: { errors: true },
      callback: (state) => {
        errors.current = state.errors ?? {};
      },
    });
    // A check through the form draws every field again, so the schema is asked
    // first, and the form hears only of an error that is gone or reads
    // otherwise: one wrong line must not slow down the typing in all others.
    async function checkAgain(name: string, values: T) {
      const asked = await ask.current(values, undefined, {
        fields: {},
        shouldUseNativeValidation: false,
      });
      const still = new Set(errorLeaves(asked.errors).map(asRead));
      // Read again: a reset meanwhile has taken its errors away.
      const mended = mayBeMended(errors.current, name)
        .filter((leaf) => !still.has(asRead(leaf)))
        .map((leaf) => leaf.path as FieldPath<T>);
      if (mended.length > 0) await form.trigger(mended);
    }
    const stopValues = form.subscribe({
      formState: { values: true },
      callback: ({ name, values }) => {
        // A reset sends its values with no field name, before it clears the
        // errors: re-checking then would bring back the errors it removes.
        if (name === undefined) return;
        if (mayBeMended(errors.current, name).length === 0) return;
        void checkAgain(name, values);
      },
    });
    return () => {
      stopErrors();
      stopValues();
    };
  }, [form]);

  return form;
}
