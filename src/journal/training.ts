import { trainingFix } from '../marking/origin';
import type { ObservationDraft } from '../observations/readings';
import { MemoryJournal } from './memory';
import { StaleSnapshot, SurveyJournal, type JournalStorage } from './survey';

export const TRAINING_TIME = '2026-06-10T09:00:00.000Z';

// The opening visit mixes a quick cover-class walkthrough (Jules, classes under
// the 2026 spring standard) with exact percentage repeats (Mei). E1 holds a band
// whose possible gap against the percentage re-read straddles the 15-point
// review threshold, so the review bench must flag uncertain evidence rather
// than resolve it from a midpoint. E2 holds a definite beyond-threshold conflict.
export const OPENING_TRIALS: readonly ObservationDraft[] = [
  { visitId: 'Q01-A', cellId: 'E1', observerId: 'mei', taxonomyId: '2026a', fields: { M1: '20', S1: '30', F1: '0' } },
  { visitId: 'Q01-A', cellId: 'E1', observerId: 'mei', taxonomyId: '2026a', fields: { M1: '33', S1: '30', F1: '0' } },
  // C2 is the 5–25% band under cover-2026-spring; against 33% the possible gap
  // runs from 8 (33-25) to 28 (33-5) points: uncertain at a 15-point threshold.
  { visitId: 'Q01-A', cellId: 'E1', observerId: 'jules', taxonomyId: '2026b', fields: { VM: 'c2', RS: '31', CL: '0' } },
  // E2 keeps a definite beyond-threshold percentage conflict on moss (so the
  // full decision flow stays demonstrable), while Jules records the sedge as a
  // quick class band to show interval-censored coverage.
  { visitId: 'Q01-A', cellId: 'E2', observerId: 'mei', taxonomyId: '2026a', fields: { M1: '50', S1: '10', F1: '10' } },
  { visitId: 'Q01-A', cellId: 'E2', observerId: 'jules', taxonomyId: '2026b', fields: { VM: '70', RS: 'c2', CL: '12' } },
  { visitId: 'Q01-A', cellId: 'I1', observerId: 'jules', taxonomyId: '2026b', fields: { VM: '60', RS: '25', CL: '5' } },
  { visitId: 'Q01-B', cellId: 'E1', observerId: 'mei', taxonomyId: '2026b', fields: { VM: '48', RS: '45', CL: '0' } },
];

export async function installTraining(storage: JournalStorage) {
  const memory = new MemoryJournal();
  const replay = new SurveyJournal(memory, undefined, undefined, undefined, undefined, () => TRAINING_TIME);
  const first = replay.plan.quadrats[0];
  if (!first) throw new Error('The training quadrat is missing.');
  await replay.mark(0, first.id, trainingFix(first, TRAINING_TIME));
  for (const [index, draft] of OPENING_TRIALS.entries()) await replay.observe(index + 1, draft);
  const rows = await memory.read();
  if (!await storage.append(0, rows.map(({ event }) => event))) throw new StaleSnapshot();
}
