import { setImmediate } from "node:timers/promises";
import { LocalEncoder, type Encoder } from "./encoder.ts";
import { prose, word, type Memory, type Passage } from "./memory.ts";

// Limit the evidence disclosed per turn, not the population searched.
export const shortlist = 6;
export type Match = { subjectId: string; terms: string[]; project?: string };
type Features = { words: string[]; vector: Float32Array | null };
type Hit = {
  score: number;
  match: Match;
  vector: Features["vector"];
};
const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });

function terms(text: string) {
  const out = new Set<string>();
  let single = "";
  for (const { segment, isWordLike } of segmenter.segment(text)) {
    if (!isWordLike || segment.length > 32 || !/\p{L}/u.test(segment)) {
      single = "";
      continue;
    }
    const word = segment.toLowerCase();
    // ICU can split a name in unspaced text into individual characters.
    // Preserve adjacent pairs without turning all single letters into hits.
    if (word.length === 1) {
      if (single) out.add(single + word);
      single = word;
    } else {
      out.add(word);
      single = "";
    }
  }
  return [...out];
}

function similarity(a: Float32Array | null, b: Float32Array | null) {
  if (!a || !b) return 0;
  let score = 0;
  for (let i = 0; i < a.length; i++) score += a[i] * b[i];
  return score;
}

function* passages(memory: Memory) {
  yield memory.title;
  yield* memory.history;
}

// Keep the closest two alternatives in case the user needs to distinguish
// them. For the remaining places, penalize near-duplicates of earlier hits.
function select(hits: Hit[]) {
  hits.sort((a, b) => b.score - a.score);
  if (hits.length <= shortlist) return hits.map((h) => h.match);
  const picked = [hits.shift()!];
  const ranks = hits.map((h) => h.score);
  while (picked.length < shortlist) {
    const chosen = picked.at(-1)!;
    let best = 0;
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      const overlap = similarity(h.vector, chosen.vector);
      ranks[i] = Math.min(
        ranks[i],
        h.score - 0.35 * Math.max(0, overlap - 0.5),
      );
      if (picked.length > 1 && ranks[i] > ranks[best]) best = i;
    }
    picked.push(hits.splice(best, 1)[0]);
    ranks.splice(best, 1);
  }
  return picked.map((h) => h.match);
}

// Short common fragments contribute less than distinctive identifiers.
// Only compare scores within a turn. They are not probabilities.
function weight(word: string) {
  return word.length >= 4 || /[^a-z]/u.test(word) ? 1 : 0.45;
}

function evidence(
  features: Features,
  query: Features,
  weights: Map<string, number>,
) {
  const cosine = similarity(query.vector, features.vector);
  let overlap = 0;
  for (const word of features.words) overlap += weights.get(word) ?? 0;
  // Short, underspecified requests tend to match generic passages.
  const floor = query.words.length < 2 ? 0.5 : 0.28;
  if (overlap < 0.6 && cosine < floor) return 0;
  const lexical = Math.min(1, overlap);
  return Math.max(cosine, 0.47 * lexical) + 0.19 * lexical;
}

// Pass a few terms in canonical order, never a verbatim history snippet.
function labels(features: Features, weights: Map<string, number>) {
  return features.words
    .filter((w) => w.length <= 20 && weight(w) === 1)
    .sort(
      (a, b) =>
        (weights.get(b) ?? 0) - (weights.get(a) ?? 0) || b.length - a.length,
    )
    .slice(0, 5)
    .sort();
}

export class TopicSearch {
  private readonly encoder: Encoder;
  private readonly indexed = new WeakMap<Passage, Features>();

  constructor(encoder: Encoder = new LocalEncoder()) {
    this.encoder = encoder;
  }

  close() {
    this.encoder.close();
  }

  private features(p: Passage) {
    let features = this.indexed.get(p);
    if (!features) {
      const words = terms(p.text);
      features = {
        words,
        vector: words.length ? this.encoder.embed(p.text) : null,
      };
      this.indexed.set(p, features);
    }
    return features;
  }

  // Count each subject once. A long discussion repeating a term cannot
  // crowd other conversations out of the results.
  private async weights(
    words: string[],
    subjects: readonly Memory[],
    signal: AbortSignal,
  ) {
    const counts = new Map(words.map((w) => [w, 0]));
    let slice = performance.now();
    for (const memory of subjects) {
      const present = new Set<string>();
      for (const p of passages(memory)) {
        for (const word of this.features(p).words)
          if (counts.has(word)) present.add(word);
        // Give the daemon time to handle other turns while building cold
        // vectors. All the inputs belong to this exchange's snapshot.
        if (performance.now() - slice > 10) {
          await setImmediate();
          signal.throwIfAborted();
          slice = performance.now();
        }
      }
      for (const term of present) counts.set(term, counts.get(term)! + 1);
    }
    const weights = new Map<string, number>();
    for (const [word, count] of counts) {
      if (!count) continue;
      const rarity =
        Math.log1p(subjects.length / count) / Math.log1p(subjects.length);
      weights.set(word, weight(word) * rarity);
    }
    return weights;
  }

  async find(
    text: string,
    subjects: readonly Memory[],
    signal: AbortSignal,
  ): Promise<Match[]> {
    signal.throwIfAborted();
    const clean = prose(text);
    const words = terms(clean);
    if (!words.length || !subjects.length) return [];
    const query = { words, vector: this.encoder.embed(clean.slice(0, 512)) };
    const weights = await this.weights(words, subjects, signal);
    signal.throwIfAborted();
    const hits: Hit[] = [];
    for (const memory of subjects) {
      const project = word(clean, memory.project.text)
        ? memory.project.text
        : undefined;
      let score = 0;
      let best: Passage | undefined;
      for (const p of passages(memory)) {
        const strength = evidence(this.features(p), query, weights);
        if (!strength) continue;
        const recent = p === memory.request || p === memory.reply;
        const rank = strength + (recent ? 0.015 : 0);
        if (rank > score) {
          score = rank;
          best = p;
        }
      }
      if (!best && !project) continue;
      const termsForMatch =
        best && (best.role === "request" || best.role === "reply")
          ? labels(this.features(best), weights)
          : [];
      hits.push({
        score: score + (project ? 0.3 : 0),
        vector: best ? this.features(best).vector : null,
        match: { subjectId: memory.id, terms: termsForMatch, project },
      });
    }
    return select(hits);
  }
}
