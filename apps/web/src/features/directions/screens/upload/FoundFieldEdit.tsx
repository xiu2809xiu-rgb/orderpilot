import { zodResolver } from "@hookform/resolvers/zod";
import {
  DOCUMENT_FIELD_KINDS,
  documentValueSchemaFor,
} from "@orderpilot/shared";
import { useEffect, useId, useMemo } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ProgressButton } from "@/components/common/ProgressButton";
import { UnsentText } from "@/components/form/UnsentText";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { FoundField } from "./foundFields";
import type { Outcome } from "./useFieldReview";
import {
  labelOf,
  midSentence,
  saveId,
  whileRunning,
  type Running,
} from "./reviewState";

/**
 * Where an edit starts. A field read from hidden or instruction-like text that
 * nobody has decided starts empty: the text that was read must not be one Enter
 * away from being saved as the person's own.
 */
export const editStart = (field: FoundField) =>
  field.review.status === "PENDING" && field.review.mustBeTyped
    ? ""
    : (field.review.finalValue ?? field.value ?? "");

/**
 * The edit of one found field: a labelled input with the help for its kind,
 * checked in the browser by the same schema the server applies, and then by the
 * server, whose refusal is said at the field and keeps what was typed. Enter
 * saves and Escape cancels; the input keeps focus whatever happens.
 */
export function FoundFieldEdit({
  field,
  running,
  refused,
  words,
  onSave,
  onCancel,
  onTyping,
}: {
  field: FoundField;
  running: Running;
  /** True while the server's refusal of this field's last save is shown. */
  refused: boolean;
  /** The refusal's words, drawn by the parent so they are one element. */
  words: (id: string) => React.ReactNode;
  onSave: (value: string) => Promise<Outcome>;
  onCancel: () => void;
  onTyping: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  const inputId = useId();
  const hintId = useId();
  const errorId = useId();
  const kind = DOCUMENT_FIELD_KINDS[field.key];
  const schema = useMemo(
    () => z.object({ value: documentValueSchemaFor(field.key) }),
    [field.key],
  );
  const form = useForm<{ value: string }>({
    resolver: zodResolver(schema),
    defaultValues: { value: editStart(field) },
  });
  const { ref, onChange, ...input } = form.register("value");
  const clientCode = form.formState.errors.value?.message;
  const invalid = clientCode !== undefined || refused;
  const label = midSentence(labelOf(field, t));
  const fresh = editStart(field) === "";

  useEffect(() => {
    form.setFocus("value");
  }, [form]);

  const save = form.handleSubmit(async ({ value }) => {
    const outcome = await onSave(value);
    if (outcome && !outcome.ok) form.setFocus("value");
  });
  const keys = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (running === null) onCancel();
    } else if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void save();
    }
  };
  const shared = {
    ...input,
    id: inputId,
    "aria-invalid": invalid,
    "aria-describedby": `${hintId}${invalid ? ` ${errorId}` : ""}`,
    onKeyDown: keys,
    onChange: (
      event: React.ChangeEvent<HTMLInputElement & HTMLTextAreaElement>,
    ) => {
      void onChange(event);
      onTyping();
    },
    className: "fs-14",
  };

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      className="flex flex-col gap-1.5"
    >
      <UnsentText holds={form.formState.isDirty} />
      <label htmlFor={inputId} className="fs-14 font-medium">
        {t("found.edit.label", { label })}
      </label>
      {kind === "address" ? (
        <Textarea ref={ref} rows={3} {...shared} />
      ) : (
        <Input ref={ref} {...shared} />
      )}
      <p id={hintId} className="fs-12 text-muted-foreground">
        {t(`found.edit.hint.${kind}`)} {t("found.edit.keys")}
        {fresh && field.review.mustBeTyped
          ? ` ${t("found.edit.emptyNote")}`
          : ""}
      </p>
      {clientCode !== undefined ? (
        <p id={errorId} role="alert" className="fs-14 text-destructive">
          {t(`found.refusal.${clientCode}`)}
        </p>
      ) : refused ? (
        words(errorId)
      ) : null}
      <div className="flex flex-wrap gap-2">
        <ProgressButton
          id={saveId(field)}
          type="submit"
          size="sm"
          variant="outline"
          {...whileRunning(running, saveId(field))}
          aria-label={t("found.act.saveLabel", { label })}
          className="pointer-coarse:h-11"
        >
          {t("found.act.save")}
        </ProgressButton>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          // A save in flight cannot be taken back, and its refusal needs this form to land on.
          disabled={running !== null}
          aria-label={t("found.act.cancelLabel", { label })}
          onClick={onCancel}
          className="pointer-coarse:h-11"
        >
          {t("found.act.cancel")}
        </Button>
      </div>
    </form>
  );
}
