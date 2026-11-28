/** Small dense-vector helpers. Vectors are plain number arrays. */

export function dot(left: readonly number[], right: readonly number[]): number {
  let sum = 0;
  const length = Math.min(left.length, right.length);

  for (let index = 0; index < length; index += 1) {
    sum += (left[index] ?? 0) * (right[index] ?? 0);
  }

  return sum;
}

export function norm(vector: readonly number[]): number {
  return Math.sqrt(dot(vector, vector));
}

/** Unit-length copy; a zero vector stays zero. */
export function normalise(vector: readonly number[]): number[] {
  const length = norm(vector);
  return length === 0 ? vector.map(() => 0) : vector.map((value) => value / length);
}

/** Weighted mean of equally sized vectors. Returns undefined for no input. */
export function weightedMean(
  vectors: readonly (readonly number[])[],
  weights?: readonly number[],
): number[] | undefined {
  const first = vectors[0];

  if (!first) {
    return undefined;
  }

  const result = new Array<number>(first.length).fill(0);
  let total = 0;

  vectors.forEach((vector, row) => {
    const weight = weights?.[row] ?? 1;
    total += weight;

    for (let index = 0; index < result.length; index += 1) {
      result[index] = (result[index] ?? 0) + weight * (vector[index] ?? 0);
    }
  });

  return total === 0 ? result : result.map((value) => value / total);
}

/** Cosine similarity, assuming both inputs are unit length. */
export function cosine(left: readonly number[], right: readonly number[]): number {
  return dot(left, right);
}

/**
 * Removes the corpus mean and renormalises. Sentence-embedding models put all
 * texts in a narrow cone (unrelated cases still score around 0.6), so
 * centring spreads similarities and makes distances meaningful.
 */
export function centre(vectors: Map<string, number[]>): Map<string, number[]> {
  const mean = weightedMean([...vectors.values()]);
  const result = new Map<string, number[]>();

  if (!mean) {
    return result;
  }

  for (const [id, vector] of vectors) {
    result.set(id, normalise(vector.map((value, index) => value - (mean[index] ?? 0))));
  }

  return result;
}

/** Deterministic PRNG (mulberry32) so projections are reproducible. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
