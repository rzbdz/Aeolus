import { createRequire } from "node:module";
import { dirname, join } from "node:path";

// Encoders return unit vectors, or null for text outside their vocabulary.
export interface Encoder {
  embed(text: string): Float32Array | null;
  close(): void;
}

function open(): Encoder {
  const require = createRequire(import.meta.url);
  const root = dirname(require.resolve("leanvec/package.json"));
  return require("leanvec").loadLeanvec({
    table: join(root, "dist", "leanvec.f32"),
    tokenizer: join(root, "dist", "leanvec.tokenizer.json"),
    cacheBytes: 4 * 1024 * 1024,
  });
}

export class LocalEncoder implements Encoder {
  private active?: Encoder;
  private closed = false;
  private readonly load: () => Encoder;

  constructor(load = open) {
    this.load = load;
  }

  embed(text: string) {
    if (this.closed || !text) return null;
    try {
      this.active ??= this.load();
      return this.active.embed(text);
    } catch {
      // An unreadable model must not block console use or cause a remote
      // fallback. Avoid repeatedly reopening it on every message.
      this.close();
      console.error(
        "Local topic vectors unavailable. Using text matches only.",
      );
      return null;
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.active?.close();
    this.active = undefined;
  }
}
