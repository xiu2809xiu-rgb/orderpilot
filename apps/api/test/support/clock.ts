import { DocumentClock } from "../../src/modules/documents/document-clock.js";
import { PictureClock } from "../../src/modules/profile-pictures/picture-clock.js";

/**
 * Clocks stopped at one instant. The documents and profile pictures modules
 * each have their own abstract clock that doubles as an injection token, and a
 * plain `{ now }` literal is refused by lint where one is expected. Each hands
 * out a copy, as the real clock hands out a new Date, so a service that
 * changes the date it received cannot move the clock.
 */
export class FixedDocumentClock extends DocumentClock {
  constructor(private readonly instant: Date) {
    super();
  }

  now(): Date {
    return new Date(this.instant);
  }
}

export class FixedPictureClock extends PictureClock {
  constructor(private readonly instant: Date) {
    super();
  }

  now(): Date {
    return new Date(this.instant);
  }
}
