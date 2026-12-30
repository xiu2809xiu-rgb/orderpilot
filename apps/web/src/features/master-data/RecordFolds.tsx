import type { ReactNode } from "react";
import "./record.css";

/**
 * The third layer of a record's page: what few people need, each behind one
 * line (`Fold`) and a thin rule apart. All of them start closed.
 */
export function RecordFolds({ children }: { children: ReactNode }) {
  return <div className="rec-folds">{children}</div>;
}
