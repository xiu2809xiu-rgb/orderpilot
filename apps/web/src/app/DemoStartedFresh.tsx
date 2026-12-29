import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { forgetSession } from "@/lib/api/auth";

/**
 * What the ended-session dialog says when the demo went back to its sample data.
 * The page under it shows records that are gone, and what was typed belongs to
 * them. So nothing is kept, and the one way on is the sign-in page.
 */
export function DemoStartedFresh() {
  const { t } = useTranslation("signin");
  const navigate = useNavigate();
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("startedFresh.title")}</DialogTitle>
        <DialogDescription>{t("startedFresh.description")}</DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button
          onClick={() => {
            void forgetSession().then(() => navigate("/login"));
          }}
        >
          {t("startedFresh.signIn")}
        </Button>
      </DialogFooter>
    </>
  );
}
