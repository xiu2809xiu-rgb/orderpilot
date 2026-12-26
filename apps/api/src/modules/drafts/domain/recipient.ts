/**
 * The made-up address a new draft starts with: synthetic data holds no
 * customer email. Built from the customer's number, so it is plainly not a
 * real person's, and it passes the reserved-address rule by construction. The
 * rule itself lives in the mail module and is not imported here: a test says
 * the two agree.
 */
export function placeholderRecipientOf(customerNo: string | null): string {
  let slug = "";
  const lowered = (customerNo ?? "").toLowerCase();
  for (let i = 0; i < lowered.length; i += 1) {
    const char = lowered.charAt(i);
    const isLabelChar =
      (char >= "a" && char <= "z") ||
      (char >= "0" && char <= "9") ||
      char === "-";
    slug += isLabelChar ? char : "-";
  }
  slug = slug.replace(/^-+|-+$/g, "");
  return `${slug.length > 0 ? slug : "customer"}@customers.example.test`;
}
