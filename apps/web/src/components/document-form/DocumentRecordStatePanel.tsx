import { SearchX } from "lucide-react";
import { useTranslation } from "react-i18next";
import { EmptyState, ErrorPanel, PermissionDenied } from "@/components/common";
import { DocumentBones } from "./DocumentBones";
import type { DocumentRecordState, SectionTitles } from "./types";

/** The record-level states: the form's own shape while it loads, and the pieces the lists use. */
export function DocumentRecordStatePanel({
  state,
  titles,
}: {
  state: DocumentRecordState;
  titles: SectionTitles | undefined;
}) {
  const { t } = useTranslation("document-form");
  switch (state.kind) {
    case "loading":
      return (
        <DocumentBones
          notices={state.notices ?? false}
          firstIsFixed={state.firstIsFixed ?? false}
          titles={titles}
        />
      );
    case "error":
      return (
        <ErrorPanel
          error={state.error}
          {...(state.onRetry ? { onRetry: state.onRetry } : {})}
        />
      );
    case "denied":
      return (
        <PermissionDenied
          {...(state.description ? { description: state.description } : {})}
        />
      );
    case "notFound":
      return (
        <EmptyState
          icon={SearchX}
          title={t("state.notFoundTitle")}
          description={state.description ?? t("state.notFoundDescription")}
        />
      );
  }
}
