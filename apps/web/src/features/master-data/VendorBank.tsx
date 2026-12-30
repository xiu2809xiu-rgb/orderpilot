import { Lock } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { MaskedField, VendorDetail } from "@orderpilot/shared";
import { Fold } from "@/components/parts/Fold";
import { KeyFacts, MaskedText } from "./pieces";
import "./record.css";

type BankAccount = VendorDetail["bankAccounts"][number];

/** The first bank field the server hid, which carries the reason it gave. */
function hiddenField(account: BankAccount | undefined): MaskedField | null {
  if (!account) return null;
  return (
    [
      account.bankName,
      account.bankAccountNo,
      account.swiftCode,
      account.iban,
    ].find((field) => field.masked) ?? null
  );
}

/** One quiet line with a lock: who may read the account, or why this role may not. */
function LockedLine({ words }: { words: string }) {
  return (
    <p className="rec-quiet flex items-center gap-2">
      <Lock className="size-4 shrink-0" aria-hidden="true" />
      {words}
    </p>
  );
}

/**
 * The vendor's bank accounts, behind one line. A role that may read them sees
 * each account's details, under a plain line on who may: it is the normal state
 * for Finance, not a warning. A role that may not sees one line with the
 * server's reason, because rows of dots tell it nothing more. The server's
 * answer decides, never the role.
 */
export function VendorBank({ accounts }: { accounts: BankAccount[] }) {
  const { t } = useTranslation("master-data");
  const { t: tc } = useTranslation("components");
  const hidden = hiddenField(accounts[0]);
  let body;
  if (accounts.length === 0) {
    body = <p className="rec-quiet">{t("vendor.bank.empty")}</p>;
  } else if (hidden) {
    body = (
      <LockedLine
        words={tc(`masked.reasons.${hidden.reason ?? "bankDetails"}`)}
      />
    );
  } else {
    body = (
      <>
        <LockedLine words={t("vendor.bank.financeOnly")} />
        {accounts.map((account) => (
          <KeyFacts
            key={account.code}
            facts={[
              {
                id: "bankName",
                label: t("vendor.bank.name"),
                value: <MaskedText field={account.bankName} mono={false} />,
              },
              {
                id: "bankAccountNo",
                label: t("vendor.bank.accountNo"),
                value: <MaskedText field={account.bankAccountNo} />,
              },
              {
                id: "swiftCode",
                label: t("vendor.bank.swift"),
                value: <MaskedText field={account.swiftCode} />,
              },
              {
                id: "iban",
                label: t("vendor.bank.iban"),
                value: <MaskedText field={account.iban} />,
              },
              {
                id: "code",
                label: t("vendor.bank.code"),
                value: <span className="font-mono">{account.code}</span>,
              },
            ]}
          />
        ))}
      </>
    );
  }
  return (
    <Fold summary={t("vendor.bank.title", { count: accounts.length })}>
      <div className="rec-fold-parts">{body}</div>
    </Fold>
  );
}
