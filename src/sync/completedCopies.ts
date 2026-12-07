import { detectRecurrenceCompletion } from '../caldav/recurrenceDetector';
import { CommonTask, SyncChange } from './types';

/**
 * Apple Reminders completes one occurrence of a recurring reminder in two
 * writes: it moves the series' due date to the next occurrence, and it saves
 * a completed copy of the finished occurrence as a new VTODO (new UID, no
 * RRULE). The date move alone already reads as a completion, which completes
 * the vault task and spawns its next occurrence, so the copy is a duplicate.
 * Left alone, it is created as a stray task in the new-tasks file.
 *
 * Drop such copies from the vault creates and delete them on the server.
 * A copy is a new, completed, non-recurring server task whose title and due
 * date match an open recurring baseline task, and that series either moved
 * on to its next occurrence in this sync or has not moved yet (the copy can
 * arrive one sync before the date move).
 *
 * Mutates the change lists in place.
 */
export function dropCompletedOccurrenceCopies(
  toObsidian: SyncChange[],
  toCalDAV: SyncChange[],
  caldavByKey: Map<string, CommonTask>,
  baseline: CommonTask[],
): void {
  const series = baseline.filter(t => t.recurrenceRule && t.status === 'TODO' && t.dueDate);
  if (series.length === 0) return;

  const claimed = new Set<string>();

  for (let i = toObsidian.length - 1; i >= 0; i--) {
    const change = toObsidian[i];
    if (!isCompletedCopyCandidate(change)) continue;

    const match = series.find(s =>
      !claimed.has(s.uid) &&
      s.title === change.task.title &&
      s.dueDate === change.task.dueDate &&
      seriesFinishedOccurrence(s, caldavByKey.get(s.uid)),
    );
    if (!match) continue;

    claimed.add(match.uid);
    toObsidian.splice(i, 1);
    toCalDAV.push({ type: 'delete', task: change.task });
  }
}

function isCompletedCopyCandidate(change: SyncChange): boolean {
  return (
    change.type === 'create' &&
    change.task.status === 'DONE' &&
    !change.task.recurrenceRule &&
    change.task.dueDate !== null
  );
}

function seriesFinishedOccurrence(base: CommonTask, current: CommonTask | undefined): boolean {
  if (!current) return false;
  if (current.recurrenceRule && current.status === 'TODO' && current.dueDate === base.dueDate) {
    return true;
  }
  return detectRecurrenceCompletion(current, base).reason === 'date-bumped';
}
