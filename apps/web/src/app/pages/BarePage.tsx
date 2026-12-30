import type { ReactNode } from "react";
import { Brand } from "../shell/Brand";

/** The frame of a page that stands on its own, without the shell: the mark, and a `main` of its own. */
export function BarePage({ children }: { children: ReactNode }) {
  return (
    <main
      id="main"
      tabIndex={-1}
      className="mx-auto max-w-3xl p-6 outline-none"
    >
      <div className="mb-8">
        <Brand collapsed={false} />
      </div>
      {children}
    </main>
  );
}
