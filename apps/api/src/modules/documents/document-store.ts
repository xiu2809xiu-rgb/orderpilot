import { randomUUID } from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { ObjectStorage } from "../../storage/object-storage.js";
import type { AllowedDocumentType } from "./domain/allowed-types.js";

/**
 * Writes and deletes document objects through ObjectStorage. The key is made
 * by the server and never holds the person's file name.
 */
@Injectable()
export class DocumentStore {
  private readonly logger = new Logger(DocumentStore.name);

  constructor(@Inject(ObjectStorage) private readonly storage: ObjectStorage) {}

  /** A new key for one stored document: never reused, so the bytes at a key never change. */
  newKey(type: AllowedDocumentType, now: Date): string {
    const year = String(now.getUTCFullYear());
    const month = String(now.getUTCMonth() + 1).padStart(2, "0");
    return `documents/${year}/${month}/${randomUUID()}.${type.extension}`;
  }

  async put(
    key: string,
    bytes: Uint8Array,
    type: AllowedDocumentType,
  ): Promise<void> {
    await this.storage.put(key, bytes, { contentType: type.mediaType });
  }

  /** The stored bytes, or null when the object is gone. */
  async read(key: string): Promise<Uint8Array | null> {
    const stored = await this.storage.get(key);
    return stored === null ? null : new Uint8Array(stored.body);
  }

  /** Deletes an object that has no row, such as the new one of an upload whose row was not stored. */
  async deleteKeyQuietly(key: string, traceId: string): Promise<boolean> {
    try {
      await this.storage.delete(key);
      return true;
    } catch (error) {
      // The class only: a message could quote a key or a response.
      this.logger.error(
        {
          traceId,
          errorName: error instanceof Error ? error.name : "NonError",
        },
        "A document object with no row could not be deleted",
      );
      return false;
    }
  }
}
