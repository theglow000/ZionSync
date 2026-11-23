/**
 * The conversion's safety gates. --apply writes nothing while any of these
 * returns a reason, and a live run with any reason is reported as failed.
 */
import { undecidedItems } from "./steps";
import { driftedCollections } from "./backup";

/** Why a conversion result is not clean ([] = clean). */
export function problems(result, decisions) {
  const out = [];
  const undecided = undecidedItems(result.keeperList, decisions).length;
  if (undecided) out.push(`${undecided} keeper items lack a decision`);
  if (result.invalidDecisions.length)
    out.push(`${result.invalidDecisions.length} decisions are not valid`);
  if (result.failures.length)
    out.push(`${result.failures.length} verify failures`);
  if (result.pendingFailures.length)
    out.push(
      `${result.pendingFailures.length} checks wait on undecided keeper items`,
    );
  return out;
}

/** Why live may not be written: it changed since the backup was taken. */
export function driftReasons(backupFingerprint, liveFingerprint) {
  const changed = driftedCollections(backupFingerprint, liveFingerprint);
  return changed.length
    ? [`live changed since the backup: ${changed.join(", ")}`]
    : [];
}

export const restoreCommand = (dir) =>
  `node --env-file=.env.local node_modules/.bin/jiti scripts/restore-song-identity.js "${dir}" --apply`;
