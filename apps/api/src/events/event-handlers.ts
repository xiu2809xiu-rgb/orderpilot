import { Injectable } from "@nestjs/common";
import type { PublishedEventName } from "@orderpilot/shared";
import type { EventCompleter, EventHandler } from "./event-types.js";

interface Listeners<Name extends PublishedEventName> {
  readonly handlers: EventHandler<Name>[];
  completer: EventCompleter<Name> | null;
}

const nobody = <Name extends PublishedEventName>(): Listeners<Name> => ({
  handlers: [],
  completer: null,
});

/**
 * Who does what when an event happens. A module registers its handlers in
 * `onModuleInit`, and the delivery starts only after every module has done so.
 * The publisher knows none of them: area 1 confirms a document, and area 3
 * checks it, without either importing the other.
 */
@Injectable()
export class EventHandlers {
  private readonly names = new Set<string>();
  private readonly byEvent: {
    readonly [Name in PublishedEventName]: Listeners<Name>;
  } = {
    "document.confirmed": nobody(),
    "document.reopened": nobody(),
    "check.completed": nobody(),
  };

  register<Name extends PublishedEventName>(handler: EventHandler<Name>): void {
    if (this.names.has(handler.name)) {
      throw new RangeError(
        `An event handler called "${handler.name}" is registered already.`,
      );
    }
    this.names.add(handler.name);
    this.byEvent[handler.event].handlers.push(handler);
  }

  completeWith<Name extends PublishedEventName>(
    completer: EventCompleter<Name>,
  ): void {
    const listeners: Listeners<Name> = this.byEvent[completer.event];
    if (listeners.completer !== null) {
      throw new RangeError(
        `The event ${completer.event} has a completer already.`,
      );
    }
    listeners.completer = completer;
  }

  /** In the order they were registered. */
  of<Name extends PublishedEventName>(
    name: Name,
  ): readonly EventHandler<Name>[] {
    return this.byEvent[name].handlers;
  }

  completerOf<Name extends PublishedEventName>(
    name: Name,
  ): EventCompleter<Name> | null {
    return this.byEvent[name].completer;
  }
}
