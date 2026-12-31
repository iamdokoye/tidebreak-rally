import type { MapId } from '../track/maps';
import { BOSS, CHAPTERS } from './stages';

/** Best stars for every stage of every chapter, 0 for not cleared. */
export type Progress = Record<MapId, number[]>;

/** The shape of a save. Raise it, and turn older saves into the new shape in `openSave`, when that changes. */
export const SAVE_VERSION = 2;

/** What gets written: the stars, as they always were, and a version beside them. A save without one is version 1. */
export const packSave = (progress: Progress) => JSON.stringify({ version: SAVE_VERSION, ...progress });

/**
 * Reads the newest copy that is whole. `raw` is the save, then its backup. `locked` means it was written by a newer
 * version of the game: it is shown as far as it can be read, and must not be written over.
 */
export function openSave(raw: (string | null)[]): { progress: Progress; locked: boolean } {
  for (const text of raw) {
    let data: unknown;
    try {
      data = JSON.parse(text ?? 'null');
    } catch {
      continue; // cut short or damaged: the backup is next
    }
    if (typeof data !== 'object' || data === null || !CHAPTERS.some(({ map }) => Array.isArray((data as Record<string, unknown>)[map]))) continue;
    const { version } = data as { version?: unknown };
    return { progress: cleanProgress(data), locked: typeof version === 'number' && version > SAVE_VERSION };
  }
  return { progress: cleanProgress(null), locked: false };
}

/** The best of both for every stage, so two open tabs never undo each other's wins. */
export const mergeProgress = (a: Progress, b: Progress) =>
  Object.fromEntries(CHAPTERS.map(({ map }) => [map, a[map].map((n, i) => Math.max(n, b[map][i]))])) as Progress;

/** Saved progress may be missing, old or edited. */
export function cleanProgress(raw: unknown): Progress {
  const saved = (raw ?? {}) as Record<string, unknown>;
  return Object.fromEntries(CHAPTERS.map(({ map, stages }) => {
    const list = Array.isArray(saved[map]) ? (saved[map] as unknown[]) : [];
    return [map, stages.map((_, i) => (Number.isInteger(list[i]) ? Math.min(3, Math.max(0, list[i] as number)) : 0))];
  })) as Progress;
}

/** A chapter opens when the boss before it is beaten. */
export const chapterOpen = (p: Progress, chapter: number) => chapter === 0 || (chapter < CHAPTERS.length && p[CHAPTERS[chapter - 1].map][BOSS] > 0);
/** Each stage opens the next. */
export const stageOpen = (p: Progress, chapter: number, stage: number) => chapterOpen(p, chapter) && (stage === 0 || p[CHAPTERS[chapter].map][stage - 1] > 0);

/** The first stage still to clear in a chapter, or its boss when all are done. */
export function nextStage(p: Progress, chapter: number) {
  const at = p[CHAPTERS[chapter].map].findIndex((s) => s === 0);
  return at < 0 ? BOSS : at;
}
/** The furthest chapter open. */
export const currentChapter = (p: Progress) => CHAPTERS.reduce((best, _, i) => (chapterOpen(p, i) ? i : best), 0);

/** Drivers from beaten bosses, by position in `DRIVERS`. */
export const wonDrivers = (p: Progress) => CHAPTERS.filter((c) => p[c.map][BOSS] > 0).map((c) => c.boss.driver);

export const starsIn = (p: Progress, map: MapId) => p[map].reduce((a, b) => a + b, 0);
