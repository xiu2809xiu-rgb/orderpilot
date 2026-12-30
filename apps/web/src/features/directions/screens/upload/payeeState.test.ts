import { CLASSIFIED_DOCUMENT_TYPES } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { getDocumentPayeeReadQueryKey } from "@/lib/api/generated/endpoints/documents/documents";
import { createQueryClient } from "@/lib/query";
import { decidedOwn, decidedVendor, ownPaper, payeeView } from "./payeeHarness";
import { payeeProgressIn, payeeProgressOf, payeeStageOf } from "./payeeState";
import { STORED_ID } from "./uploadHarness";

const PI = "PROFORMA_INVOICE";

describe("what the card shows or asks", () => {
  it("asks nothing about our own paper, whose text says so", () => {
    expect(payeeStageOf(ownPaper())).toBe("ours");
  });

  it("asks for the vendor of a paper that bills Spectra", () => {
    expect(payeeStageOf(payeeView({ suggested: "VENDOR" }))).toBe("vendor");
  });

  it("asks whose paper it is when the page does not say, or only a picture does", () => {
    expect(payeeStageOf(payeeView({ suggested: null }))).toBe("ask");
    expect(payeeStageOf(payeeView({ suggested: "OWN" }))).toBe("ask");
  });

  it("shows an answer while it holds, and asks again when it can no longer be true", () => {
    expect(payeeStageOf(decidedVendor())).toBe("decided");
    // Said to be our own, and then the customer was corrected to Spectra.
    const own = { ...decidedOwn, vendorNo: null, vendorName: null };
    expect(
      payeeStageOf(payeeView({ decision: own, suggested: "VENDOR" })),
    ).toBe("vendor");
  });
});

describe("what the review counts", () => {
  it("counts nothing for any other kind of document, or before its type is decided", () => {
    const others = CLASSIFIED_DOCUMENT_TYPES.filter((type) => type !== PI);
    expect(others.length).toBeGreaterThan(3);
    for (const type of [...others, null]) {
      for (const opened of [false, true]) {
        expect(payeeProgressOf(type, payeeView(), false, opened)).toBeNull();
        expect(payeeProgressOf(type, undefined, false, opened)).toBeNull();
      }
    }
  });

  it("counts a question that is on its way as left, and one that could not be asked not at all", () => {
    expect(payeeProgressOf(PI, undefined, false, false)).toBe("left");
    expect(payeeProgressOf(PI, undefined, true, false)).toBeNull();
  });

  it("counts what the server says, also after a later ask failed", () => {
    expect(payeeProgressOf(PI, payeeView(), true, false)).toBe("left");
    expect(payeeProgressOf(PI, decidedVendor(), true, false)).toBe("decided");
    expect(payeeProgressOf(PI, ownPaper(), false, false)).toBeNull();
  });

  it("counts an answer that a person has open as open, whether one stands or none is needed", () => {
    expect(payeeProgressOf(PI, decidedVendor(), false, true)).toBe("open");
    expect(payeeProgressOf(PI, ownPaper(), false, true)).toBe("open");
    // Nobody has answered yet: there is nothing to go back to.
    expect(payeeProgressOf(PI, payeeView(), false, true)).toBe("left");
  });
});

describe("the same, from what the page holds at this moment", () => {
  const key = getDocumentPayeeReadQueryKey(STORED_ID);

  it("is left while nothing is known", () => {
    expect(payeeProgressIn(createQueryClient(), STORED_ID, PI, false)).toBe(
      "left",
    );
  });

  it("is the server's answer once there is one", () => {
    const client = createQueryClient();
    client.setQueryData(key, { data: decidedVendor() });
    expect(payeeProgressIn(client, STORED_ID, PI, false)).toBe("decided");
    expect(payeeProgressIn(client, STORED_ID, PI, true)).toBe("open");
    client.setQueryData(key, { data: payeeView() });
    expect(payeeProgressIn(client, STORED_ID, PI, false)).toBe("left");
    expect(payeeProgressIn(client, STORED_ID, "CUSTOMER_PO", false)).toBeNull();
  });

  it("is not counted once it could not be asked", async () => {
    const client = createQueryClient();
    const refused = new ApiError("FORBIDDEN", "no", 403, "t-7");
    await client
      .query({ queryKey: key, queryFn: () => Promise.reject(refused) })
      .catch(() => undefined);
    expect(payeeProgressIn(client, STORED_ID, PI, false)).toBeNull();
  });
});
