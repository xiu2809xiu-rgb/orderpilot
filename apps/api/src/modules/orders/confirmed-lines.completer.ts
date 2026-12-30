import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import {
  documentFieldId,
  type ConfirmedDocumentLine,
  type DocumentConfirmedData,
} from "@orderpilot/shared";
import { EventHandlers } from "../../events/event-handlers.js";
import type { EventCompleter } from "../../events/event-types.js";
import { PoMasterLists } from "../master-data/po-master-lists.js";
import { PoMasterMatcher } from "./domain/po-master-match.js";

/**
 * Completes `document.confirmed` with the Business Central item of each line
 * (P-15, ADR 0111). It matches as Create order does: on the item No., the part
 * number and the vendor's item No., and never on a description, which can only
 * make a line a possible match for a person to look at.
 *
 * It lives here because the documents module knows neither master data nor the
 * matching rule. A failed look-up is thrown on, so the event waits for master
 * data instead of telling the checks that no line has an item.
 */
@Injectable()
export class ConfirmedLinesCompleter
  implements EventCompleter<"document.confirmed">, OnModuleInit
{
  readonly event = "document.confirmed";

  constructor(
    @Inject(EventHandlers) private readonly events: EventHandlers,
    @Inject(PoMasterLists) private readonly lists: PoMasterLists,
  ) {}

  onModuleInit(): void {
    this.events.completeWith(this);
  }

  async complete(data: DocumentConfirmedData): Promise<DocumentConfirmedData> {
    // An AWB has no line, so there is nothing to ask master data.
    if (data.lines.length === 0) return data;
    const matcher = new PoMasterMatcher([], await this.lists.items());
    const printed = new Map(data.fields.map((f) => [f.id, f.finalValue]));
    const lines = data.lines.map((line): ConfirmedDocumentLine => {
      const description = printed.get(
        documentFieldId("lines.description", line.lineIndex),
      );
      const match = matcher.item(line.partNumber, description ?? null);
      if (match.matchedNo !== null) {
        return { ...line, itemNo: match.matchedNo, matchStatus: "MATCHED" };
      }
      const possible = match.possibleMatches.length > 0;
      return {
        ...line,
        itemNo: null,
        matchStatus: possible ? "POSSIBLE" : "UNMATCHED",
      };
    });
    return { ...data, lines };
  }
}
