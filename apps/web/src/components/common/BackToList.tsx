import { ArrowLeft } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";

/** From a record back to the list it belongs to, above the head of its page. */
export function BackToList({ to, label }: { to: string; label: string }) {
  return (
    <Button
      asChild
      variant="ghost"
      size="sm"
      className="dx-back -ml-2 self-start text-muted-foreground pointer-coarse:h-11"
    >
      <Link to={to}>
        <ArrowLeft aria-hidden="true" />
        {label}
      </Link>
    </Button>
  );
}
