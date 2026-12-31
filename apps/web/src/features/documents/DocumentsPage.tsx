import { Upload } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import { DOCUMENT_SEARCH_MIN, type DocumentListRow } from "@orderpilot/shared";
import { UPLOAD_PATH, useUploadEntry } from "@/app/shell/demoParts";
import { apiParams, useUrlQuery } from "@/components/common";
import { ListPage, type ListAction } from "@/components/list-page";
import { Button } from "@/components/ui/button";
import {
  documentsList,
  useDocumentsFilters,
  useDocumentsList,
} from "@/lib/api/generated/endpoints/documents/documents";
import type { DocumentsListParams } from "@/lib/api/generated/model";
import { hasPermission, useSessionStore } from "@/stores/session";
import { documentColumns, reviewPath } from "./documentColumns";
import {
  DOCUMENT_ADDRESS,
  DOCUMENT_FILTERS,
  documentFilters,
} from "./documentFilters";
import { documentTitle } from "./documentNames";
import { useNearNotice } from "./useNearNotice";

// The order is fixed, newest first, so no column sorts.
const SORTABLE: readonly string[] = [];

/** Export and Print. Given a reason, they wait and say it. */
const outputs = (reason: string | undefined): ListAction<DocumentListRow>[] =>
  (["export", "print"] as const).map((kind) => ({
    id: kind,
    kind,
    permission: "documents.read",
    enabledFor: () => reason,
  }));

const toReview = (row: DocumentListRow) => reviewPath(UPLOAD_PATH, row.id);

/**
 * The document cabinet: a person's own uploads, newest first, with what is filed
 * about each (ADR 0094, 0109 and 0130). One search box finds a document by its
 * numbers, its company or a part number, and what only comes close is said to be
 * that. A title opens the review page only where the session can open it, so no
 * link ever leads to a refusal or a missing page.
 */
export default function DocumentsPage() {
  const { t } = useTranslation(["documents", "list-page", "form", "common"]);
  const navigate = useNavigate();
  const session = useSessionStore((state) => state.session);
  const mayUpload = hasPermission(session, "documents.upload");
  const opensOrders = hasPermission(session, "orders.read");
  const opens = useUploadEntry();
  const [query, setQuery] = useUrlQuery(DOCUMENT_FILTERS, DOCUMENT_ADDRESS);
  const params: DocumentsListParams = apiParams(query, SORTABLE);
  const list = useDocumentsList(params, {
    query: {
      placeholderData: (previous) => previous,
      // A confirm or a reading on the review page changed the rows, so every
      // visit asks instead of drawing a list up to 30 seconds old.
      staleTime: 0,
    },
  });
  const choices = useDocumentsFilters({ query: { staleTime: 0 } }).data?.data;
  const { search, filters: applied } = query;
  const near = useNearNotice(t, list, query);
  // Nothing may act on what only comes close (ADR 0130): in a file or on paper
  // nobody could tell it from a match.
  const waits = near === null ? undefined : t("close.output");
  const columns = useMemo(
    () =>
      documentColumns(t, {
        reviewHref: opens ? toReview : undefined,
        opensOrders,
        search,
      }),
    [t, opens, opensOrders, search],
  );
  const filters = useMemo(
    () => documentFilters(t, choices, applied),
    [t, choices, applied],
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
                if (row) void navigate(toReview(row));
              },
            },
            ...outputs(waits),
          ]
        : outputs(waits),
    [opens, navigate, waits],
  );
  const loadMatches = async (page: number) => {
    const answer = await documentsList({ ...params, page, pageSize: 200 });
    // An export can start while the rows of the last answer are still shown.
    if (answer.meta.close) throw new Error("Nothing matches exactly");
    return answer;
  };

  return (
    <ListPage
      // Not "documents": columns that somebody chose for the list this page had
      // before would switch on those that are meant to wait behind Columns.
      tableId="document-cabinet"
      title={t("title")}
      description={t("description")}
      caption={t("caption")}
      columns={columns}
      rowKey={(row) => row.id}
      rowLabel={documentTitle}
      query={query}
      onQueryChange={setQuery}
      list={list}
      actions={actions}
      searchPlaceholder={t("searchPlaceholder")}
      searchMin={DOCUMENT_SEARCH_MIN}
      filters={filters}
      notice={near}
      loadPage={loadMatches}
      exportOptions={{ fileName: "documents" }}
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
