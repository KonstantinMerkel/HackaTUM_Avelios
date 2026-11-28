import { UMAP } from "umap-js";
import { dot, seededRandom } from "./vector.js";

const PROJECTION_SEED = 20261128;
const UMAP_MIN_POINTS = 8;

/** First principal direction of centred data, by power iteration. */
function principalAxis(rows: number[][], random: () => number, exclude?: number[]): number[] {
  const dimensions = rows[0]?.length ?? 0;
  let axis = Array.from({ length: dimensions }, () => random() - 0.5);

  for (let iteration = 0; iteration < 60; iteration += 1) {
    const next = new Array<number>(dimensions).fill(0);

    for (const row of rows) {
      const projection = dot(row, axis);
      for (let index = 0; index < dimensions; index += 1) {
        next[index] = (next[index] ?? 0) + projection * (row[index] ?? 0);
      }
    }

    if (exclude) {
      const overlap = dot(next, exclude);
      for (let index = 0; index < dimensions; index += 1) {
        next[index] = (next[index] ?? 0) - overlap * (exclude[index] ?? 0);
      }
    }

    const length = Math.sqrt(dot(next, next));
    if (length === 0) {
      break;
    }
    axis = next.map((value) => value / length);
  }

  return axis;
}

function pca(rows: number[][], random: () => number): [number, number][] {
  const first = principalAxis(rows, random);
  const second = principalAxis(rows, random, first);
  return rows.map((row) => [dot(row, first), dot(row, second)]);
}

/** Scales both axes together into [-1, 1], keeping the aspect ratio. */
function rescale(points: [number, number][]): [number, number][] {
  if (points.length === 0) {
    return points;
  }

  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const centreX = (Math.max(...xs) + Math.min(...xs)) / 2;
  const centreY = (Math.max(...ys) + Math.min(...ys)) / 2;
  const half = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2;
  const scale = half === 0 ? 1 : 1 / half;

  return points.map(([x, y]) => [
    Math.round((x - centreX) * scale * 1000) / 1000,
    Math.round((y - centreY) * scale * 1000) / 1000,
  ]);
}

/**
 * Projects centred unit vectors to 2D for the case map. UMAP keeps local
 * neighbourhoods (similar cases stay together); with very few records it
 * falls back to PCA. Both are seeded, so the same data gives the same map.
 */
export function projectTo2d(rows: number[][]): [number, number][] {
  if (rows.length === 0) {
    return [];
  }

  if (rows.length === 1) {
    return [[0, 0]];
  }

  const random = seededRandom(PROJECTION_SEED);

  if (rows.length < UMAP_MIN_POINTS) {
    return rescale(pca(rows, random));
  }

  const umap = new UMAP({
    nComponents: 2,
    // Tuned on the seed set: tightest same-group spacing at equal 2D purity.
    nNeighbors: Math.min(10, rows.length - 1),
    minDist: 0.05,
    spread: 1,
    distanceFn: (left, right) => 1 - dot(left, right),
    random,
  });

  const embedding = umap.fit(rows) as number[][];
  return rescale(embedding.map((point) => [point[0] ?? 0, point[1] ?? 0]));
}
