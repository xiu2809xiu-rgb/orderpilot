import { Injectable } from "@nestjs/common";

/**
 * The time the document rules use, behind a class so a test can pass one fixed
 * moment: the upload limits and every row's dates read it. An abstract class
 * so it is also the injection token.
 */
export abstract class DocumentClock {
  abstract now(): Date;
}

@Injectable()
export class SystemDocumentClock extends DocumentClock {
  now(): Date {
    return new Date();
  }
}
