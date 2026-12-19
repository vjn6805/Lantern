/** k-gram hashing and winnowing (Schleimer, Wilkerson & Aiken 2003). */
import type { Token } from "./text.ts";

export interface Fingerprint {
  /** 52-bit safe integer hash of the k-gram. */
  hash: number;
  /** Token index where the k-gram starts. */
  pos: number;
}

const FNV_OFFSET_A = 0x811c9dc5;
const FNV_OFFSET_B = 0x01000193;
const FNV_PRIME = 0x01000193;

function fnv1a(parts: string[], seed: number): number {
  let h = seed >>> 0;
  for (const part of parts) {
    for (let i = 0; i < part.length; i++) {
      h ^= part.charCodeAt(i);
      h = Math.imul(h, FNV_PRIME) >>> 0;
    }
    h ^= 0x1f; // separator between tokens
    h = Math.imul(h, FNV_PRIME) >>> 0;
  }
  return h >>> 0;
}

/** Hash a sequence of normalised tokens into a 52-bit safe integer. */
export function hashTokens(norms: string[], start: number, k: number): number {
  const parts: string[] = [];
  for (let i = 0; i < k; i++) parts.push(norms[start + i] ?? "");
  const a = fnv1a(parts, FNV_OFFSET_A);
  const b = fnv1a(parts.map((p) => p + "\u0002"), FNV_OFFSET_B);
  // 32 bits from a, 20 bits from b → 52-bit integer (safe in JS numbers).
  return a * 0x100000 + (b & 0xfffff);
}

/** Compute the rolling k-gram hashes for every k-gram start position. */
export function kgramHashes(tokens: Token[], k: number): number[] {
  const norms = tokens.map((t) => t.norm);
  const out: number[] = [];
  if (norms.length < k) return out;
  for (let i = 0; i + k <= norms.length; i++) {
    out.push(hashTokens(norms, i, k));
  }
  return out;
}

/**
 * Winnowing: for each window of `w` consecutive k-gram hashes, select the minimum
 * hash (rightmost on ties). Consecutive windows selecting the same position emit
 * one fingerprint. Guarantees detection of any shared span of >= k + w - 1 tokens.
 */
export function winnow(hashes: number[], w: number): Fingerprint[] {
  const fps: Fingerprint[] = [];
  if (hashes.length === 0) return fps;
  if (w <= 0 || hashes.length < w) {
    // Fall back to the single minimum of the whole sequence.
    let minPos = 0;
    for (let i = 1; i < hashes.length; i++) {
      if (hashes[i]! <= hashes[minPos]!) minPos = i;
    }
    return [{ hash: hashes[minPos]!, pos: minPos }];
  }
  let lastSelected = -1;
  // Monotonic deque over window positions (increasing hash, rightmost tie wins).
  const deque: number[] = [];
  for (let i = 0; i < hashes.length; i++) {
    while (deque.length > 0 && hashes[deque[deque.length - 1]!]! > hashes[i]!) deque.pop();
    deque.push(i);
    // Remove positions that fall out of the window.
    const windowStart = i - w + 1;
    while (deque.length > 0 && deque[0]! < windowStart) deque.shift();
    if (windowStart >= 0) {
      const minPos = deque[0]!;
      if (minPos !== lastSelected) {
        fps.push({ hash: hashes[minPos]!, pos: minPos });
        lastSelected = minPos;
      }
    }
  }
  return fps;
}

export function fingerprintTokens(tokens: Token[], k: number, w: number): Fingerprint[] {
  return winnow(kgramHashes(tokens, k), w);
}
