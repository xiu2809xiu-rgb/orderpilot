import type {
  AuditPackLeftOut,
  AuditPackScope,
  DocumentType,
  MaskedField,
} from "@orderpilot/shared";

/** A file that goes into a pack. It is read when its turn comes, so a pack is never held as a whole. */
export interface PackFile {
  /** Without the dot. */
  readonly extension: string;
  /** What it weighs, near enough to say whether a pack is too large. */
  readonly byteSize: number;
  /** Null when the stored file is gone or is no longer the one that came in. */
  read(): Promise<Uint8Array | null>;
}

export interface PackCheck {
  /** "Mei Tan, Support". */
  readonly by: string;
  /** Null where nothing recorded it, as with a sample. */
  readonly at: Date | null;
  /** Only the kind of paper was decided: nobody has confirmed what it says. */
  readonly typeOnly: boolean;
}

/** One paper that a pack speaks of. */
export interface PackPaper {
  /** Null when nobody knows it yet, or when it may not be said. */
  readonly type: DocumentType | null;
  readonly number: string | null;
  /** The order it hangs on. */
  readonly orderNo: string | null;
  /** Null while it is only expected. */
  readonly cameIn: Date | null;
  /** YYYY-MM-DD: when an expected one is due. */
  readonly due: string | null;
  readonly checked: PackCheck | null;
  /** Null while it is only expected. */
  readonly file: PackFile | { readonly leftOut: AuditPackLeftOut } | null;
}

/** One order of a pack, with every paper it has. */
export interface PackOrder {
  readonly orderNo: string;
  readonly customerNo: string;
  readonly customerName: string;
  readonly poNo: string;
  /** YYYY-MM-DD. */
  readonly orderDate: string;
  readonly currencyCode: string;
  readonly total: MaskedField;
  /** Area 2's words, or null when no workflow runs it. */
  readonly status: string | null;
  readonly papers: readonly PackPaper[];
}

/** What a pack would hold: worked out before the first file is read. */
export interface PackPlan {
  readonly scope: AuditPackScope;
  readonly title: string;
  readonly orders: readonly PackOrder[];
  /** The papers that hang on none of these orders. */
  readonly loose: readonly PackPaper[];
}
