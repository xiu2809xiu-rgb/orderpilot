import type { PayeeDetailWay } from "@orderpilot/shared";
import { useEffect, useRef } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { MaskedValue } from "@/components/common/MaskedValue";
import { Button } from "@/components/ui/button";
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import type { PayeeFormSent, PayeeFormValues } from "./payeeForm";
import type { PayeeDetail } from "./payeeState";
import { midSentence } from "./reviewState";
import { ShowOnPageButton } from "./ShowOnPageButton";

/** The way beside typing, by what the page prints. Typing is the only one for a value nobody could compare. */
const BESIDE_TYPING: Readonly<
  Record<PayeeDetail["found"], Exclude<PayeeDetailWay, "TYPED"> | null>
> = { read: "READ", none: "NONE", several: null, picture: null };

/**
 * One bank detail of a vendor's paper: taken as the page prints it, typed, or
 * not on the page. The value that was read is hidden here by role, so the row
 * says where it is printed and shows the place, and the person compares it on
 * the page itself.
 */
export function PayeeDetailField({
  form,
  detail,
  onShow,
}: {
  form: UseFormReturn<PayeeFormValues, unknown, PayeeFormSent>;
  detail: PayeeDetail;
  /** Absent for a file that draws no page, such as a spreadsheet. */
  onShow?: (page: number, segmentId: string | null) => void;
}) {
  const { t } = useTranslation("directions-intake");
  const { key, found, page, value: read } = detail;
  const value = `details.${key}.value` as const;
  const how = `details.${key}.how` as const;
  const typing = useWatch({ control: form.control, name: how }) === "TYPED";
  const beside = BESIDE_TYPING[found];
  const label = t(`payee.details.names.${key}`);
  const inWords = midSentence(label);
  // The input is drawn by the press that asks for it, and takes focus after that.
  const wanted = useRef(false);
  const { setFocus } = form;
  useEffect(() => {
    if (!typing || !wanted.current) return;
    wanted.current = false;
    setFocus(value);
  }, [typing, setFocus, value]);
  const change = (next: PayeeDetailWay) => {
    wanted.current = next === "TYPED";
    form.setValue(how, next, { shouldDirty: true });
    form.setValue(value, "", { shouldDirty: true });
    form.clearErrors(value);
  };
  const said = [
    t(`payee.details.${typing ? "typing" : "taken"}.${found}`, {
      where:
        page !== null && onShow
          ? t("payee.details.onPage", { page })
          : t("payee.details.inFile"),
    }),
    ...(typing ? [t(`payee.details.hint.${key}`)] : []),
    ...(typing && detail.given === "TYPED"
      ? [t("payee.details.typedBefore")]
      : []),
  ].join(" ");
  const other =
    beside === null
      ? null
      : t(
          typing
            ? `payee.details.back.${beside}`
            : `payee.details.type.${found}`,
        );

  return (
    <FormField
      control={form.control}
      name={value}
      render={({ field }) => (
        <FormItem
          hasDescription
          className="border-t border-border pt-3 first:border-t-0 first:pt-0"
        >
          {typing ? (
            <>
              <FormLabel className="fs-14 text-foreground">{label}</FormLabel>
              <FormControl>
                <Input
                  ref={field.ref}
                  name={field.name}
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  aria-required
                  autoComplete="off"
                  spellCheck={false}
                  className="fs-14 h-9 font-mono pointer-coarse:h-11"
                />
              </FormControl>
            </>
          ) : (
            <div className="fs-14 flex flex-wrap items-center gap-x-2">
              <p className="font-medium">{label}</p>
              {read ? (
                <MaskedValue
                  masked={read.masked}
                  value={read.value ?? undefined}
                  reason={read.reason ?? undefined}
                />
              ) : null}
            </div>
          )}
          <FormDescription className="fs-14 mt-0 text-muted-foreground">
            {said}
          </FormDescription>
          <FormMessage className="fs-14" />
          <div className="flex flex-wrap gap-2 empty:hidden">
            {page !== null && onShow ? (
              <ShowOnPageButton
                page={page}
                segmentId={detail.segmentIds[0] ?? null}
                onShow={onShow}
                what={inWords}
              />
            ) : null}
            {beside === null || other === null ? null : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`${other}: ${inWords}`}
                onClick={() => {
                  change(typing ? beside : "TYPED");
                }}
                className="pointer-coarse:h-11"
              >
                {other}
              </Button>
            )}
          </div>
        </FormItem>
      )}
    />
  );
}
