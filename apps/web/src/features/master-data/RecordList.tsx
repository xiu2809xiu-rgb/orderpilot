import { Link } from "react-router";
import { SectionCard } from "@/components/common";
import { RecordTable, type RecordTableProps } from "./RecordTable";
import "./record.css";

/**
 * The second layer of a record's page: its one list, on one card. The table is
 * the card and not a box inside it, so its first column stands on the edge of
 * the title.
 */
export function RecordList<Row>({
  title,
  link,
  ...table
}: RecordTableProps<Row> & {
  title: string;
  /** The way to the whole list on its own page. */
  link?: { to: string; label: string };
}) {
  return (
    <SectionCard
      title={title}
      className="rec-list"
      actions={
        link ? (
          <Link to={link.to} className="rec-link">
            {link.label}
          </Link>
        ) : undefined
      }
    >
      <RecordTable {...table} />
    </SectionCard>
  );
}
