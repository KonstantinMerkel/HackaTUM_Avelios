import { and, eq } from "drizzle-orm";
import { createHash } from "node:crypto";
import { db } from "../db/client.js";
import { embeddings, personas, records } from "../db/schema.js";
import { HashEmbedder, getEmbedder, type Embedder } from "./embedder.js";
import { projectTo2d } from "./projection.js";
import { personaEmbeddingText, recordEmbeddingText } from "./text.js";
import { centre } from "./vector.js";

export { HASH_MODEL, HashEmbedder, LocalEmbedder, getEmbedder, setEmbedder } from "./embedder.js";
export type { Embedder } from "./embedder.js";
export { cosine, centre, norm, normalise, weightedMean } from "./vector.js";

export type EmbeddingKind = "record" | "persona";

const BATCH_SIZE = 16;
/** After a failed model load, use the fallback for this long before retrying. */
const RETRY_AFTER_MS = 10 * 60 * 1000;
let configuredFailedAt: number | undefined;

export interface EmbeddingSyncResult {
  model: string;
  embedded: { records: number; personas: number };
  removed: number;
  projected: boolean;
  /** Set when the configured model failed and the hash fallback was used. */
  fallbackReason?: string;
}

interface PendingText {
  kind: EmbeddingKind;
  entityId: string;
  text: string;
}

function textHash(model: string, text: string): string {
  return createHash("sha256").update(`${model}\n${text}`, "utf8").digest("hex");
}

function currentTexts(): PendingText[] {
  const recordRows = db
    .select({
      id: records.id,
      chiefComplaint: records.chiefComplaint,
      historyOfPresentIllness: records.historyOfPresentIllness,
      diagnosis: records.diagnosis,
      topics: records.topics,
      preExistingConditions: records.preExistingConditions,
      checklist: records.checklist,
    })
    .from(records)
    .all();
  const personaRows = db.select().from(personas).all();

  return [
    ...recordRows.map((row) => ({
      kind: "record" as const,
      entityId: row.id,
      text: recordEmbeddingText(row),
    })),
    ...personaRows.map((row) => ({
      kind: "persona" as const,
      entityId: row.id,
      text: personaEmbeddingText(row),
    })),
  ];
}

async function embedAll(embedder: Embedder, pending: PendingText[]): Promise<number[][]> {
  const vectors: number[][] = [];

  for (let start = 0; start < pending.length; start += BATCH_SIZE) {
    const batch = pending.slice(start, start + BATCH_SIZE);
    vectors.push(...(await embedder.embed(batch.map((item) => item.text))));
  }

  return vectors;
}

/** Recomputes the 2D case-map coordinates for every record of the active model. */
function reproject(model: string): void {
  const rows = db
    .select({ entityId: embeddings.entityId, vector: embeddings.vector })
    .from(embeddings)
    .where(and(eq(embeddings.kind, "record"), eq(embeddings.model, model)))
    .all();
  const centred = centre(new Map(rows.map((row) => [row.entityId, row.vector])));
  const ids = [...centred.keys()];
  const points = projectTo2d(ids.map((id) => centred.get(id) ?? []));

  db.transaction((tx) => {
    ids.forEach((id, index) => {
      const [x, y] = points[index] ?? [0, 0];
      tx.update(embeddings)
        .set({ mapX: x, mapY: y })
        .where(and(eq(embeddings.kind, "record"), eq(embeddings.entityId, id)))
        .run();
    });
  });
}

async function runSync(options: SyncOptions): Promise<EmbeddingSyncResult> {
  let embedder = getEmbedder();
  let fallbackReason: string | undefined;

  if (configuredFailedAt !== undefined && Date.now() - configuredFailedAt < RETRY_AFTER_MS) {
    embedder = new HashEmbedder();
    fallbackReason = "configured model failed recently";
  }

  const texts = currentTexts();
  const stored = new Map(
    db
      .select({
        kind: embeddings.kind,
        entityId: embeddings.entityId,
        textHash: embeddings.textHash,
        mapX: embeddings.mapX,
      })
      .from(embeddings)
      .all()
      .map((row) => [`${row.kind}:${row.entityId}`, row]),
  );

  const findPending = (model: string) =>
    texts.filter(
      (item) => stored.get(`${item.kind}:${item.entityId}`)?.textHash !== textHash(model, item.text),
    );

  let pending = findPending(embedder.model);
  let vectors: number[][] = [];

  try {
    vectors = await embedAll(embedder, pending);
  } catch (error) {
    configuredFailedAt = Date.now();
    fallbackReason = error instanceof Error ? error.message : String(error);
    console.warn(`[embedding] ${embedder.model} unavailable, using ${new HashEmbedder().model}: ${fallbackReason}`);
    embedder = new HashEmbedder();
    pending = findPending(embedder.model);
    vectors = await embedAll(embedder, pending);
  }

  const live = new Set(texts.map((item) => `${item.kind}:${item.entityId}`));
  const orphans = [...stored.keys()].filter((key) => !live.has(key));

  db.transaction((tx) => {
    pending.forEach((item, index) => {
      const vector = vectors[index] ?? [];
      const values = {
        kind: item.kind,
        entityId: item.entityId,
        model: embedder.model,
        textHash: textHash(embedder.model, item.text),
        vector,
        mapX: null,
        mapY: null,
      };
      tx.insert(embeddings)
        .values(values)
        .onConflictDoUpdate({ target: [embeddings.kind, embeddings.entityId], set: values })
        .run();
    });

    for (const key of orphans) {
      const row = stored.get(key);
      if (row) {
        tx.delete(embeddings)
          .where(and(eq(embeddings.kind, row.kind), eq(embeddings.entityId, row.entityId)))
          .run();
      }
    }
  });

  const recordsChanged =
    options.reproject === true ||
    pending.some((item) => item.kind === "record") ||
    orphans.some((key) => key.startsWith("record:")) ||
    texts.some((item) => item.kind === "record" && stored.get(`record:${item.entityId}`)?.mapX == null);

  if (recordsChanged) {
    reproject(embedder.model);
  }

  return {
    model: embedder.model,
    embedded: {
      records: pending.filter((item) => item.kind === "record").length,
      personas: pending.filter((item) => item.kind === "persona").length,
    },
    removed: orphans.length,
    projected: recordsChanged,
    ...(fallbackReason ? { fallbackReason } : {}),
  };
}

export interface SyncOptions {
  /** Recompute the case-map projection even when no record changed (server start). */
  reproject?: boolean;
}

let inFlight: Promise<EmbeddingSyncResult> | undefined;

/**
 * Embeds every record and persona that is new or changed, removes rows for
 * deleted entities and refreshes the case-map projection when records
 * changed. Cheap when nothing changed; concurrent callers share one run.
 */
export function syncEmbeddings(options: SyncOptions = {}): Promise<EmbeddingSyncResult> {
  inFlight ??= runSync(options).finally(() => {
    inFlight = undefined;
  });
  return inFlight;
}

export interface StoredVectors {
  model: string | null;
  /** Centred, unit-length vectors by entity id. */
  vectors: Map<string, number[]>;
}

/**
 * Reads the stored vectors of one kind, centred on their mean. Only rows of
 * the most common model are used, so a half-migrated table never mixes spaces.
 */
export function loadVectors(kind: EmbeddingKind): StoredVectors {
  const rows = db
    .select({ entityId: embeddings.entityId, model: embeddings.model, vector: embeddings.vector })
    .from(embeddings)
    .where(eq(embeddings.kind, kind))
    .all();

  if (rows.length === 0) {
    return { model: null, vectors: new Map() };
  }

  const counts = new Map<string, number>();
  for (const row of rows) {
    counts.set(row.model, (counts.get(row.model) ?? 0) + 1);
  }
  const model = [...counts].sort((left, right) => right[1] - left[1])[0]?.[0] ?? null;

  return {
    model,
    vectors: centre(
      new Map(rows.filter((row) => row.model === model).map((row) => [row.entityId, row.vector])),
    ),
  };
}

/** Stored 2D map coordinates of records, by record id. */
export function loadMapCoordinates(): { model: string | null; points: Map<string, [number, number]> } {
  const rows = db
    .select({
      entityId: embeddings.entityId,
      model: embeddings.model,
      mapX: embeddings.mapX,
      mapY: embeddings.mapY,
    })
    .from(embeddings)
    .where(eq(embeddings.kind, "record"))
    .all();
  const points = new Map<string, [number, number]>();

  for (const row of rows) {
    if (row.mapX !== null && row.mapY !== null) {
      points.set(row.entityId, [row.mapX, row.mapY]);
    }
  }

  return { model: rows[0]?.model ?? null, points };
}
