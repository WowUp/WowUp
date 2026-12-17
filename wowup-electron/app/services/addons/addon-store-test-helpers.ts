/**
 * Just enough of electron-store for the addon repository, keyed by addon id, that also counts how often
 * the real one would read or rewrite its whole file: electron-store keeps nothing in memory, so every
 * get, has or iteration is a read, every set or delete a read plus a write, and the store setter a write.
 *
 * It's a Map, so specs can still look inside with keys(), values() and size without being counted.
 */
export class FakeAddonStore extends Map<string, unknown> {
  public reads = 0;
  public writes = 0;

  public constructor(entries: Array<[string, unknown]> = []) {
    super(entries);
    this.resetCounts();
  }

  public resetCounts(): void {
    this.reads = 0;
    this.writes = 0;
  }

  public get store(): Record<string, unknown> {
    this.reads += 1;
    return Object.fromEntries(super.entries());
  }

  public set store(value: Record<string, unknown>) {
    this.writes += 1;
    super.clear();
    for (const [key, item] of Object.entries(value)) {
      super.set(key, item);
    }
  }

  public override get(key: string): unknown {
    this.reads += 1;
    return super.get(key);
  }

  public override has(key: string): boolean {
    this.reads += 1;
    return super.has(key);
  }

  public override set(key: string, value: unknown): this {
    // Map's constructor adds its entries through set, before the counters exist
    if (this.reads !== undefined) {
      this.reads += 1;
      this.writes += 1;
    }
    return super.set(key, value);
  }

  public override delete(key: string): boolean {
    this.reads += 1;
    this.writes += 1;
    return super.delete(key);
  }

  public override [Symbol.iterator](): IterableIterator<[string, unknown]> {
    this.reads += 1;
    return super.entries();
  }
}
