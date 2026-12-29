import {
  DRAFT_BODY_MAX_LENGTH,
  DRAFT_RECIPIENT_MAX_LENGTH,
  DRAFT_SUBJECT_MAX_LENGTH,
  type Draft,
  type DraftUpdate,
} from "@orderpilot/shared";
import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { ProgressButton } from "@/components/common/ProgressButton";
import {
  applyServerError,
  FormShell,
  TextAreaField,
  TextField,
  useSaveShortcut,
  useZodForm,
} from "@/components/form";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api/errors";
import { changesOf, editorSchema, type EditorValues } from "./editorValues";

/**
 * The message as a form. It works on the draft as it was when Edit was
 * pressed: a Save carries that version, so a change made by someone else in
 * the meantime is refused and not written over.
 */
export function DraftEditor({
  draft,
  label,
  save,
  onDirty,
  onSaved,
  onCancel,
  onFailed,
}: {
  draft: Draft;
  label: string;
  save: (change: DraftUpdate & { id: string }) => Promise<unknown>;
  onDirty: (dirty: boolean) => void;
  onSaved: () => void;
  onCancel: () => void;
  onFailed: (error: unknown) => Promise<void>;
}) {
  const { t } = useTranslation("drafts");
  const [seen] = useState(draft);
  const [schema] = useState(() => editorSchema(t));
  const form = useZodForm<EditorValues>({
    schema,
    defaultValues: {
      recipient: seen.recipient,
      subject: seen.subject,
      body: seen.body,
    },
  });
  const element = useRef<HTMLFormElement>(null);
  const going = useRef(false);
  const [busy, setBusy] = useState(false);
  const [subject, body] = useWatch({
    control: form.control,
    name: ["subject", "body"],
  });

  useEffect(
    () =>
      form.subscribe({
        formState: { isDirty: true },
        callback: ({ isDirty }) => {
          onDirty(isDirty ?? false);
        },
      }),
    [form, onDirty],
  );
  useEffect(
    () => () => {
      onDirty(false);
    },
    [onDirty],
  );

  /** True when the refusal landed on the field it is about. */
  const placed = (error: unknown): boolean => {
    if (!(error instanceof ApiError)) return false;
    if (error.code === "DRAFT_CONTENT_REFUSED") {
      form.setError("body", {
        type: "server",
        message: t("problem.save.content"),
      });
      form.setFocus("body");
      return true;
    }
    if (error.code !== "VALIDATION_FAILED") return false;
    applyServerError(error, form);
    return true;
  };

  const submit = form.handleSubmit(async (values) => {
    const change = changesOf(seen, values);
    if (change === null) {
      onCancel();
      return;
    }
    try {
      await save({ id: seen.id, version: seen.version, ...change });
    } catch (error) {
      if (!placed(error)) await onFailed(error);
      return;
    }
    onDirty(false);
    onSaved();
  });
  const run = () => {
    if (going.current) return;
    going.current = true;
    setBusy(true);
    void submit().finally(() => {
      going.current = false;
      setBusy(false);
    });
  };
  useSaveShortcut(
    form,
    () => {
      // Several messages can be open: the shortcut saves the one being typed in.
      if (element.current?.contains(document.activeElement)) run();
    },
    { allowClean: true },
  );

  const counted = (value: string, max: number) =>
    t("editor.count", { count: value.length, max });
  return (
    <FormShell
      form={form}
      leaveGuard={false}
      ref={element}
      aria-label={label}
      className="max-w-[46rem]"
    >
      <TextField
        control={form.control}
        name="recipient"
        label={t("field.to")}
        hint={t("editor.toHint")}
        type="email"
        maxLength={DRAFT_RECIPIENT_MAX_LENGTH}
      />
      <TextField
        control={form.control}
        name="subject"
        label={t("field.subject")}
        hint={counted(subject, DRAFT_SUBJECT_MAX_LENGTH)}
      />
      <TextAreaField
        control={form.control}
        name="body"
        label={t("field.message")}
        hint={counted(body, DRAFT_BODY_MAX_LENGTH)}
        rows={12}
      />
      <div className="flex flex-wrap gap-2 max-sm:flex-col">
        <ProgressButton
          type="button"
          variant="outline"
          className="max-sm:min-h-11"
          progress={busy ? "working" : "idle"}
          onClick={run}
        >
          <Check aria-hidden="true" />
          {t("actions.save")}
        </ProgressButton>
        <Button
          type="button"
          variant="ghost"
          className="max-sm:min-h-11"
          aria-disabled={busy}
          onClick={() => {
            // A save on its way is not stopped by leaving, so the form stays.
            if (!going.current) onCancel();
          }}
        >
          {t("actions.cancel")}
        </Button>
      </div>
    </FormShell>
  );
}
