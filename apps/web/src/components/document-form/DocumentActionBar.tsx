import { useEffect, useState } from "react";
import type { FieldValues, UseFormReturn } from "react-hook-form";
import { useFormState } from "react-hook-form";
import { useTranslation } from "react-i18next";
import {
  useSaveProgress,
  useSaveReason,
  useViewerChanged,
} from "@/components/form";
import { useSessionStore } from "@/stores/session";
import {
  KIND_ICONS,
  NEEDS_SAVED,
  usableActions,
  warnDuplicateKinds,
} from "./actions";
import { BarButton } from "./BarButton";
import { ExtraActions } from "./ExtraActions";
import type {
  DocumentAction,
  DocumentActionKind,
  DocumentTarget,
} from "./types";
import { useActionRunner } from "./useActionRunner";

interface DocumentActionBarProps<T extends FieldValues, O> {
  form: UseFormReturn<T, unknown, O>;
  actions: readonly DocumentAction[];
  save: () => Promise<void>;
  saveNew: () => Promise<void>;
  /** Present only when the form has something to print. */
  onPrint: (() => void) | undefined;
  target: DocumentTarget;
  saveBlocked: string | undefined;
  allowClean: boolean;
}

/** The one primary button is the first of these that can run now. */
const PRIMARY_ORDER: readonly DocumentActionKind[] = [
  "save",
  "approve",
  "submit",
];

/**
 * The bar: Save, Save and new, Submit for approval, Approve or Reject, Print
 * or PDF and Void, each drawn only if the form declares it and the role holds
 * its permission. An action on what is saved waits, with its reason, while the
 * form has unsaved changes.
 */
export function DocumentActionBar<T extends FieldValues, O>({
  form,
  actions,
  save,
  saveNew,
  onPrint,
  target,
  saveBlocked,
  allowClean,
}: DocumentActionBarProps<T, O>) {
  const { t } = useTranslation("document-form");
  const session = useSessionStore((state) => state.session);
  const { isDirty } = useFormState({ control: form.control });
  const saveState = useSaveReason(form, {
    ...(saveBlocked ? { blockedReason: saveBlocked } : {}),
    allowClean,
  });
  const saving = useSaveProgress(form, saveState.isSubmitting);
  const { run, dialog, busy } = useActionRunner();
  const otherViewer = useViewerChanged();
  // The id of the blocked button last pressed. Its reason is read again on
  // every render, so the line goes away as soon as the action can run.
  const [explained, setExplained] = useState<string | null>(null);
  if (import.meta.env.DEV) warnDuplicateKinds(target.formId, actions);
  const usable = usableActions(actions, session).filter(
    (action) => action.kind !== "print" || onPrint !== undefined,
  );

  function blockedOf(action: DocumentAction): string | undefined {
    // Before anything else: the values and the record on screen belong to the
    // first person, so nothing, Print included, acts on them for the next.
    if (otherViewer) return t("bar.otherViewer");
    if (action.kind === "save" || action.kind === "saveNew") {
      if (busy) return t("bar.working");
      if (saveState.isSubmitting) return t("bar.saving");
      return saveState.reason;
    }
    if (action.blocked) return action.blocked;
    if (busy) return t("bar.working");
    // A save in flight changes what is saved, so nothing acts on it until it ends.
    if (saveState.isSubmitting) return t("bar.saving");
    if (NEEDS_SAVED.includes(action.kind) && isDirty) return t("bar.saveFirst");
    return undefined;
  }

  const progressOf = (kind: DocumentActionKind) =>
    kind === saving.by ? saving.progress : "idle";
  // What the person can do next is emphasised; a blocked Save is not, except
  // while it shows its own work, or it would change its colour with the tick.
  const primary =
    PRIMARY_ORDER.find((kind) =>
      usable.some(
        (action) =>
          action.kind === kind &&
          (progressOf(kind) !== "idle" || !blockedOf(action)),
      ),
    ) ??
    PRIMARY_ORDER.find((kind) => usable.some((action) => action.kind === kind));

  function runOf(action: DocumentAction): void {
    if (action.kind === "save") void save();
    else if (action.kind === "saveNew") void saveNew();
    else if (action.kind === "print") onPrint?.();
    else run(action);
  }

  const explainedAction = usable.find((action) => action.id === explained);
  const explanation = explainedAction ? blockedOf(explainedAction) : undefined;
  // Once the action can run, forget it, so a later block needs a new press.
  useEffect(() => {
    if (explained !== null && explanation === undefined) setExplained(null);
  }, [explained, explanation]);

  return (
    <div
      role="group"
      aria-label={t("bar.label")}
      className="flex flex-wrap items-center gap-2"
    >
      {usable.map((action) => (
        <BarButton
          key={action.id}
          label={action.label ?? t(`bar.${action.kind}`)}
          icon={action.icon ?? KIND_ICONS[action.kind]}
          primary={action.kind === primary}
          blocked={blockedOf(action)}
          progress={progressOf(action.kind)}
          {...(action.kind === "save" ? { shortcut: "Control+S" } : {})}
          onRun={() => {
            setExplained(null);
            runOf(action);
          }}
          onBlockedPress={() => {
            setExplained(action.id);
          }}
        />
      ))}
      <ExtraActions target={target} />
      {/* Always mounted, so a screen reader hears the text when it appears. */}
      <p
        role="status"
        className="w-full text-sm text-muted-foreground empty:hidden"
      >
        {explanation}
      </p>
      {dialog}
    </div>
  );
}
