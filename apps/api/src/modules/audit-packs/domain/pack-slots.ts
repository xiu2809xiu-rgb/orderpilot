/**
 * Who is having a pack made. Drawing and hashing hundreds of papers takes a
 * small server seconds, so only a few packs are made at once, and one for each
 * sign-in: nobody can take every place, and a second press starts nothing.
 */
export class PackSlots {
  private readonly taken = new Set<string>();

  constructor(private readonly most: number) {}

  /** A way to give the place back, or null when there is none to have. */
  take(signIn: string): (() => void) | null {
    if (this.taken.has(signIn) || this.taken.size >= this.most) return null;
    this.taken.add(signIn);
    return () => {
      this.taken.delete(signIn);
    };
  }
}
