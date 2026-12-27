import { useMemo, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  FormShell,
  SaveButton,
  useFormSave,
  useZodForm,
} from "@/components/form";
import { Button } from "@/components/ui/button";
import {
  PAYEE_FORM_PATHS,
  payeeFormSchema,
  payeeFormStart,
  type PayeeFormSent,
  type PayeeFormValues,
} from "./payeeForm";
import { PayeeDetailField } from "./PayeeDetailField";
import { PAYEE_FORM_ID, type Payee } from "./payeeState";
import { PayeeVendorField } from "./PayeeVendorField";

/**
 * A press on a button first takes focus out of the box being typed in. An empty
 * one then gets its error line, the button moves down from under the pointer,
 * and the click is lost. So a press on a button here leaves focus in the box.
 * The vendor's search is left as it is: it looks its text up when focus leaves.
 */
function holdFocus(event: MouseEvent) {
  const box = document.activeElement;
  if (
    event.target instanceof Element &&
    event.target.closest("button") !== null &&
    box instanceof HTMLInputElement &&
    box.getAttribute("role") !== "combobox" &&
    event.currentTarget.contains(box)
  ) {
    event.preventDefault();
  }
}

/**
 * Which vendor a proforma invoice asks to be paid, and into which account. It
 * starts from what the page prints, so the common case is one press for the
 * vendor and one to save. A save that is refused keeps what was typed and says
 * why at the field it is about.
 */
export function PayeeVendorForm({
  payee,
  onSave,
  onSaved,
  onCancel,
  onShow,
}: {
  payee: Payee;
  /** Sends the answer. A refusal it throws is shown at its field. */
  onSave: (values: PayeeFormSent) => Promise<void>;
  onSaved: () => void;
  /** Absent when there is no other answer to go back to. */
  onCancel?: () => void;
  onShow?: (page: number, segmentId: string | null) => void;
}) {
  const { t } = useTranslation("directions-intake");
  const schema = useMemo(() => payeeFormSchema(t), [t]);
  // The start is the page's reading when the form opened: a later one never takes what was typed.
  const form = useZodForm<PayeeFormValues, PayeeFormSent>({
    schema,
    defaultValues: payeeFormStart(payee),
  });
  const save = useFormSave(form, {
    onSave,
    onSaved,
    serverPaths: PAYEE_FORM_PATHS,
  });
  return (
    <FormShell
      form={form}
      id={PAYEE_FORM_ID}
      aria-label={t("payee.form.name")}
      className="w-full"
      onMouseDown={holdFocus}
    >
      <PayeeVendorField form={form} printedName={payee.printedName} />
      <div className="flex flex-col gap-3">
        <div>
          <h4 className="fs-14 font-medium">{t("payee.form.details")}</h4>
          <p className="fs-14 text-muted-foreground">
            {t("payee.form.hidden")}
          </p>
        </div>
        <div className="flex flex-col gap-3">
          {payee.details.map((detail) => (
            <PayeeDetailField
              key={detail.key}
              form={form}
              detail={detail}
              onShow={onShow}
            />
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <SaveButton
          form={form}
          onSave={save}
          label={t("payee.actions.save")}
          // Confirm the document is the page's one primary button.
          variant="outline"
          // Everything but the vendor can stand as the page prints it.
          allowClean
        />
        {onCancel ? (
          <Button
            type="button"
            variant="ghost"
            disabled={form.formState.isSubmitting}
            onClick={onCancel}
            className="pointer-coarse:h-11"
          >
            {t("payee.actions.cancel")}
          </Button>
        ) : null}
      </div>
    </FormShell>
  );
}
