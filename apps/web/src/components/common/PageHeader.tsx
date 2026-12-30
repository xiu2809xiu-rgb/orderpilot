import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";
import { formatLongDay } from "@/lib/format";
import { opticalStyle } from "@/lib/opticalEdge";
import { HeadBlocks, type HeadWait } from "./HeadBlocks";
import { PrimaryButton } from "./PrimaryButton";
import { usePrimaryAction, type PrimaryAction } from "./primaryAction";
import { WholeInTitle } from "./WholeInTitle";
import "./page-header.css";

interface PageHeaderProps {
  title: string;
  /** A part of the title that never breaks across lines, such as a document number. */
  keepWhole?: string;
  /** The one line under the title. */
  description?: string;
  /** The same line, under the name the parts head gave it. `description` wins. */
  intro?: string;
  /** Badges beside the title. */
  meta?: ReactNode;
  /** How many records the list holds, shown quietly beside the title. */
  total?: number;
  /**
   * How many samples the list shows beside those records. They are named as
   * samples and never added to `total`. None says nothing.
   */
  samples?: number;
  /**
   * Set until the numbers and the badges are known. Grey blocks stand for them
   * and all of them come together, so that nothing beside the title moves.
   */
  waiting?: HeadWait | undefined;
  /**
   * The list's one primary action. It becomes the button on the right, and
   * the N key runs it. Leave it out where no record is started from this page.
   */
  primaryAction?: PrimaryAction;
  /** Other buttons on the right, beside the primary action. */
  actions?: ReactNode;
  /** 2 for a header inside a page that already has its h1, such as a gallery section. */
  headingLevel?: 1 | 2;
  /** Today's date under the title, for the home page. A list has no use for it. */
  showDate?: boolean;
}

/**
 * The head of every page: the gradient title with its count, one line under
 * it, and the page's buttons on the right with at most one primary button. It
 * is the one head of the app: the parts head (`components/parts/PageHeader`)
 * draws the same markup and classes, so a screen reads the same wherever it is.
 */
export function PageHeader({
  title,
  keepWhole,
  description,
  intro,
  meta,
  total,
  samples = 0,
  waiting,
  primaryAction,
  actions,
  headingLevel = 1,
  showDate = false,
}: PageHeaderProps) {
  const Heading = headingLevel === 1 ? "h1" : "h2";
  const { t } = useTranslation("components");
  usePrimaryAction(primaryAction);
  const line = description ?? intro;
  return (
    <header className="dx-page-head ph-head">
      <div className="ph-title">
        <Heading
          className={
            headingLevel === 1
              ? "dx-title optical-start"
              : "fs-20 optical-start font-semibold tracking-tight"
          }
          style={opticalStyle(title)}
        >
          <WholeInTitle title={title} whole={keepWhole} />
        </Heading>
        {waiting ? (
          <HeadBlocks waiting={waiting} badges={meta} />
        ) : (
          <>
            {total !== undefined ? (
              <span className="ph-count">
                <span aria-hidden="true">{total.toLocaleString("en")}</span>
                <span className="sr-only">
                  {t("header.total", { count: total })}
                </span>
              </span>
            ) : null}
            {samples > 0 ? (
              <span className="ph-count">
                {t("header.samples", { count: samples })}
              </span>
            ) : null}
            {meta}
          </>
        )}
      </div>
      {showDate ? (
        <p className="dx-title-context">{formatLongDay(new Date())}</p>
      ) : null}
      {line ? (
        <p className="dx-page-intro fs-14 max-w-prose">{line}</p>
      ) : waiting === "record" ? (
        <Skeleton
          still
          aria-hidden="true"
          className="dx-page-intro h-5 w-72 max-w-full"
        />
      ) : null}
      {actions || primaryAction ? (
        <div className="dx-page-actions">
          {actions}
          {primaryAction ? <PrimaryButton action={primaryAction} /> : null}
        </div>
      ) : null}
    </header>
  );
}
