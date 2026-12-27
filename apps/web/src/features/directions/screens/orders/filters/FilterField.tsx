import type { ReactNode } from "react";

/**
 * One control with its label always in view, above it. A placeholder is never
 * the label: it disappears while a person types.
 */
export function FilterField({
  label,
  htmlFor,
  children,
}: {
  label: string;
  /** The id of the control, so the label names it. */
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <label htmlFor={htmlFor} className="fs-14 block w-fit font-medium">
        {label}
      </label>
      {children}
    </div>
  );
}
