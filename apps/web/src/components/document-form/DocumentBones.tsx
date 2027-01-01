import { useTranslation } from "react-i18next";
import { FormGrid } from "@/components/form";
import { Section } from "@/components/parts/Section";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { SectionTitles } from "./types";

/** One field: its name, its box, and the line under it if it has one. */
function FieldBones({ hint, wide }: { hint?: string; wide?: boolean }) {
  return (
    <div className={cn("grid content-start gap-2", wide && "sm:col-span-2")}>
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-9 pointer-coarse:h-11" />
      {hint ? <Skeleton className={cn("-mt-1", hint)} /> : null}
    </div>
  );
}

/** What the form says first, in a frame of its own: a name and a few lines. */
function NoticeBones() {
  return (
    <div className="grid grid-cols-1 gap-s2 rounded-md border px-s2 py-s2">
      <Skeleton className="h-5 w-28" />
      <Skeleton className="h-5 w-xl max-w-full" />
      <Skeleton className="h-5 w-md max-w-full" />
      <Skeleton className="h-5 w-lg max-w-full" />
    </div>
  );
}

/**
 * A document's form while what it needs is on its way: the bar and the two
 * cards it starts with, in their own frames and under their own titles, with a
 * block where each field will stand. One that opens with its notices has their
 * shape there instead, and one whose first field cannot be changed has no line
 * under that field. It is announced once as loading, and the rest is hidden
 * from a screen reader.
 */
export function DocumentBones({
  titles,
  notices,
  firstIsFixed,
}: {
  titles: SectionTitles | undefined;
  notices: boolean;
  firstIsFixed: boolean;
}) {
  const { t } = useTranslation("document-form");
  const { t: tc } = useTranslation("components");
  return (
    <div role="status" aria-busy="true" className="df-form">
      <span className="sr-only">{tc("states.loading")}</span>
      <div className="contents" aria-hidden="true">
        <div className="df-bar">
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-8 w-19 pointer-coarse:h-11" />
            <Skeleton className="h-8 w-34 pointer-coarse:h-11" />
          </div>
        </div>
        {notices ? (
          <NoticeBones />
        ) : (
          <>
            <Section title={titles?.header ?? t("sections.header")} work>
              <FormGrid>
                <FieldBones
                  wide
                  {...(firstIsFixed
                    ? {}
                    : { hint: "h-8 w-64 max-w-full sm:h-4 sm:w-96" })}
                />
                <FieldBones hint="h-4 w-52 max-w-full" />
                <FieldBones />
                <FieldBones />
                <FieldBones />
                <FieldBones />
              </FormGrid>
            </Section>
            <Section title={titles?.lines ?? t("sections.lines")} work>
              <div className="space-y-s2">
                <Skeleton still className="h-9 pointer-coarse:h-11" />
                <Skeleton still className="h-9 pointer-coarse:h-11" />
                <Skeleton className="h-8 w-24 pointer-coarse:h-11" />
              </div>
            </Section>
          </>
        )}
      </div>
    </div>
  );
}
