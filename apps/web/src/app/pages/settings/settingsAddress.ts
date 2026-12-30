import type { SectionId } from "./sections";

/** Where one section of Settings is. */
export const settingsAddress = (section: SectionId): string =>
  `/settings?section=${section}`;

/** Where one page of the help guide is: in Settings, under Help (ADR 0127). */
export const helpAddress = (topic: string): string =>
  `${settingsAddress("help")}&topic=${encodeURIComponent(topic)}`;
