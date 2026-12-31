import { Upload } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import { DOCUMENT_STATES, type DocumentListRow } from "@orderpilot/shared";
import { apiParams, useUrlQuery } from "@/components/common";
import {
  ListPage,
  type ListAction,
  type ListFilter,
} from "@/components/list-page";
import { Button } from "@/components/ui/button";
import { UPLOAD_PATH, useUploadEntry } from "@/app/shell/demoParts";
import { useDocumentsList } from "@/lib/api/generated/endpoints/documents/documents";
import type { DocumentsListParams } from "@/lib/api/generated/model";
import { hasPermission, useSessionStore } from "@/stores/session";
import { documentColumns, reviewPath } from "./documentColumns";

const URL_FILTERS = { state: DOCUMENT_STATES };
// The order is fixed, newest first, so no column sorts.
const SORTABLE: readonly string[] = [];

/**
 * The person's own uploads, newest first, with the state of each (#524, ADR
 * 0094). A name opens the review page only where the session can open it, so
 * no link ever lands on a refusal or a missing page.
 */
export default function DocumentsPage() {
  const { t } = useTranslation(["documents", "list-page", "form"]);
  const navigate = useNavigate();
  const session = useSessionStore((state) => state.session);
  const mayUpload = hasPermission(session, "documents.upload");
  const opens = useUploadEntry();
  const [address, setQuery] = useUrlQuery(URL_FILTERS, { pageSize: 25 });
  // This page has no search box yet (#230, step 3), so a search typed into the
  // address is dropped here: no chip claims a filter that the page does not show.
  const query = useMemo(() => ({ ...address, search: "" }), [address]);
  const params: DocumentsListParams = apiParams(query, SORTABLE);
  const list = useDocumentsList(params, {
    query: {
      placeholderData: (previous) => previous,
      // A confirm or a reading on the review page changed the rows, so every
      // visit asks instead of drawing a list up to 30 seconds old.
      staleTime: 0,
    },
  });
  const columns = useMemo(
    () =>
      documentColumns(
        t,
        opens
          ? (row: DocumentListRow) => reviewPath(UPLOAD_PATH, row.id)
          : undefined,
      ),
    [t, opens],
  );
  const filters = useMemo<ListFilter[]>(
    () => [
      {
        id: "state",
        label: t("filters.state"),
        allLabel: t("filters.allStates"),
        options: DOCUMENT_STATES.map((state) => ({
          value: state,
          label: t(`states.${state}`),
        })),
      },
    ],
    [t],
  );
  // View, not rowHref: the review page is not a record page, and a row with an
  // href would send a Ctrl+click on a cell to the current tab.
  const actions = useMemo<readonly ListAction<DocumentListRow>[]>(
    () =>
      opens
        ? [
            {
              id: "view",
              kind: "view",
              permission: "documents.upload",
              onRun: ([row]) => {
                if (row) void navigate(reviewPath(UPLOAD_PATH, row.id));
              },
            },
          ]
        : [],
    [opens, navigate],
  );

  return (
    <ListPage
      tableId="documents"
      title={t("title")}
      description={t("description")}
      caption={t("caption")}
      columns={columns}
      rowKey={(row) => row.id}
      rowLabel={(row) => row.name}
      query={query}
      onQueryChange={setQuery}
      list={list}
      actions={actions}
      searchable={false}
      filters={filters}
      empty={{
        title: t("empty.title"),
        description: mayUpload
          ? t("empty.description")
          : t("empty.cannotUpload"),
        ...(opens
          ? {
              action: (
                <Button
                  asChild
                  variant="outline"
                  className="pointer-coarse:h-11"
                >
                  <Link to={UPLOAD_PATH}>
                    <Upload aria-hidden="true" />
                    {t("empty.upload")}
                  </Link>
                </Button>
              ),
            }
          : {}),
      }}
    />
  );
}
