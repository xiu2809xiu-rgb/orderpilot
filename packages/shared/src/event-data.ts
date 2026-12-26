import { z } from "zod";
import { checkCompletedSchema } from "./checks.js";
import {
  documentConfirmedDataSchema,
  documentReopenedDataSchema,
} from "./document-handoff.js";
import type { DomainEvent, EventName } from "./events.js";

/**
 * The events that can be published: each one has a schema of its data below
 * (P-15, ADR 0111). To publish another name of `EVENT_NAMES`, add it here with
 * its schema, so that its publisher and every consumer read one shape.
 */
export const PUBLISHED_EVENT_NAMES = [
  "document.confirmed",
  "document.reopened",
  // Area 3's, and nobody publishes it yet.
  "check.completed",
] as const satisfies readonly EventName[];
export const publishedEventNameSchema = z.enum(PUBLISHED_EVENT_NAMES);
export type PublishedEventName = z.infer<typeof publishedEventNameSchema>;

const schemas = {
  "document.confirmed": documentConfirmedDataSchema,
  "document.reopened": documentReopenedDataSchema,
  "check.completed": checkCompletedSchema,
} as const satisfies Readonly<Record<PublishedEventName, z.ZodType>>;

/** What each event carries, by its name. */
export type EventDataMap = {
  [Name in PublishedEventName]: z.infer<(typeof schemas)[Name]>;
};
export type EventData<Name extends PublishedEventName> = EventDataMap[Name];

/** The schema of each event's data. Typed by name, so that generic code keeps the link between the two. */
export const EVENT_DATA_SCHEMAS: {
  readonly [Name in PublishedEventName]: z.ZodType<EventDataMap[Name]>;
} = schemas;

/** One event as a consumer sees it: the wrapper, with the data of its name. */
export interface EventOf<Name extends PublishedEventName> extends Omit<
  DomainEvent,
  "name" | "data"
> {
  readonly name: Name;
  readonly data: EventData<Name>;
}
