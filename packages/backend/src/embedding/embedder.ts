import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { normalise } from "./vector.js";

/** Turns texts into unit-length vectors. */
export interface Embedder {
  /** Identifies the vector space; rows from another model are re-embedded. */
  readonly model: string;
  embed(texts: string[]): Promise<number[][]>;
}

export const HASH_MODEL = "hash-v1";
const HASH_DIMENSIONS = 384;
const DEFAULT_LOCAL_MODEL = "Xenova/bge-small-en-v1.5";
const DEFAULT_CACHE_DIR = fileURLToPath(new URL("../../data/models", import.meta.url));

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 2);
}

function bucket(feature: string): { index: number; sign: number } {
  const digest = createHash("sha1").update(feature).digest();
  return { index: digest.readUInt32BE(0) % HASH_DIMENSIONS, sign: (digest[4] ?? 0) & 1 ? 1 : -1 };
}

/**
 * Deterministic offline embedder: signed feature hashing of unigrams and
 * bigrams. Texts sharing words land close together. Used by tests, the E2E
 * check and as a fallback when the local model cannot be loaded.
 */
export class HashEmbedder implements Embedder {
  readonly model = HASH_MODEL;

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => {
      const vector = new Array<number>(HASH_DIMENSIONS).fill(0);
      const words = tokens(text);
      const features = [...words, ...words.slice(1).map((word, index) => `${words[index]} ${word}`)];

      for (const feature of features) {
        const { index, sign } = bucket(feature);
        vector[index] = (vector[index] ?? 0) + sign;
      }

      return normalise(vector);
    });
  }
}

type FeatureExtractor = (
  texts: string[],
  options: { pooling: "cls" | "mean"; normalize: boolean },
) => Promise<{ tolist(): number[][] }>;

/**
 * Sentence embeddings with transformers.js, running on the CPU in-process.
 * The model is downloaded once into EMBEDDING_CACHE_DIR (default
 * packages/backend/data/models) and works offline afterwards.
 */
export class LocalEmbedder implements Embedder {
  private extractor: Promise<FeatureExtractor> | undefined;

  constructor(
    readonly model: string = process.env.EMBEDDING_MODEL ?? DEFAULT_LOCAL_MODEL,
    private readonly cacheDir: string = process.env.EMBEDDING_CACHE_DIR ?? DEFAULT_CACHE_DIR,
  ) {}

  private load(): Promise<FeatureExtractor> {
    this.extractor ??= (async () => {
      const transformers = await import("@huggingface/transformers");
      transformers.env.cacheDir = this.cacheDir;
      const pipe = await transformers.pipeline("feature-extraction", this.model, { dtype: "q8" });
      return pipe as unknown as FeatureExtractor;
    })();

    // A failed load must not poison later attempts.
    this.extractor.catch(() => {
      this.extractor = undefined;
    });

    return this.extractor;
  }

  async embed(texts: string[]): Promise<number[][]> {
    const extractor = await this.load();
    const output = await extractor(texts, { pooling: "cls", normalize: true });
    return output.tolist();
  }
}

let cached: Embedder | undefined;

/**
 * `EMBEDDINGS=hash` selects the offline hash embedder, anything else the
 * local transformers.js model.
 */
export function getEmbedder(): Embedder {
  cached ??= process.env.EMBEDDINGS === "hash" ? new HashEmbedder() : new LocalEmbedder();
  return cached;
}

/** Test seam: replace or reset the embedder. */
export function setEmbedder(embedder: Embedder | undefined): void {
  cached = embedder;
}
