import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateCoverage } from '../src/coverage/summary';
import { FIELD_PLAN } from '../src/design/plan';
import { MemoryJournal } from '../src/journal/memory';
import { installTraining, OPENING_TRIALS, TRAINING_TIME } from '../src/journal/training';
import { StaleSnapshot, SurveyJournal } from '../src/journal/survey';
import { cellPosition, distanceMeters, trainingFix } from '../src/marking/origin';

const trial = OPENING_TRIALS[0]!;
const first = FIELD_PLAN.quadrats[0]!;
const fix = trainingFix(first, TRAINING_TIME);
const choice = { visitId: 'Q01-A', cellId: 'E2', reviewerId: 'avery', chosenId: 'observation-6', reason: 'Readings checked in field notes' };

test('origin quality and eligibility gate production writes', async () => {
  const journal = new SurveyJournal(new MemoryJournal());
  await assert.rejects(journal.observe(0, trial), /Mark the quadrat/);
  await assert.rejects(journal.mark(0, first.id, { ...fix, accuracyM: 13 }), /quality/);
  await assert.rejects(journal.mark(0, first.id, { ...fix, latitude: fix.latitude + 0.001 }), /outside/);
  const origin = await journal.mark(0, first.id, fix);
  const sample = cellPosition(origin, first.cells[3]!);
  assert.ok(Math.abs(distanceMeters(origin.fix, sample) - Math.sqrt(13)) < 0.001);
  await assert.rejects(journal.mark(1, first.id, fix), /already marked/);
  await assert.rejects(journal.observe(1, { ...trial, cellId: 'OTHER' }), /cell in this quadrat/);
  await assert.rejects(journal.observe(1, { ...trial, visitId: 'Q01-B', observerId: 'sam' }), /not qualified/);
  await assert.rejects(journal.observe(1, { ...trial, fields: { ...trial.fields, M1: 'not-a-reading' } }), /percentage 0–100 or a/);
  await assert.rejects(journal.observe(1, { ...trial, fields: { ...trial.fields, M1: '-1' } }), /percentage 0–100 or a/);
  await assert.rejects(journal.observe(1, { ...trial, taxonomyId: '2026b' }), /outside the selected register/);
  assert.equal((await journal.snapshot()).revision, 1);
});

test('repeat measurements retain evidence without increasing the denominator', async () => {
  const storage = new MemoryJournal();
  await installTraining(storage);
  const journal = new SurveyJournal(storage);
  const state = await journal.snapshot();
  const firstVisit = journal.coverage(state, 'Q01-A');
  const edge = firstVisit.species[0]!.strata[0]!;
  const cell = journal.review(state, 'Q01-A')[0]!;
  assert.equal(state.observations.length, 7);
  assert.equal(cell.observations.length, 3);
  // E1 has no effective reading while the class band straddles the threshold,
  // so a class walkthrough plus a percentage re-read never adds a second cell.
  assert.deepEqual(edge.samples, []);
  assert.deepEqual(cell.uncertainTaxa, ['moss']);
  assert.deepEqual(cell.conflictTaxa, []);
  assert.deepEqual(firstVisit.unresolvedCells, ['E1', 'E2']);
  assert.deepEqual(firstVisit.missingCells, ['I2']);
  // I1 is an exact percentage, so its point estimate survives unchanged.
  assert.equal(journal.coverage(state, 'Q01-B').species[0]!.percent, 48);
  assert.equal(journal.coverage(state, 'Q02-A').species[0]!.percent, null);
  // Zero readings still contribute to the denominator once a cell is effective.
  const i1Forb = firstVisit.species[2]!.strata[1]!.samples[0]!;
  assert.equal(i1Forb.lower, 5);
  assert.equal(i1Forb.censored, false);
  await assert.rejects(installTraining(storage), StaleSnapshot);
});

test('class walkthroughs enter estimation as intervals, never midpoints', async () => {
  const storage = new MemoryJournal();
  await installTraining(storage);
  const journal = new SurveyJournal(storage, undefined, undefined, undefined, undefined, () => TRAINING_TIME);
  const state = await journal.snapshot();
  const review = journal.review(state, 'Q01-A');
  const e2 = review.find((cell) => cell.cellId === 'E2')!;
  // Sedge at E2 is a c2 class (5–25% under the 2026 spring standard) stored
  // against the frozen scale, with no synthesized point value.
  const classReading = e2.observations
    .find((entry) => entry.id === 'observation-6')!
    .readings.find((reading) => reading.taxonId === 'sedge')!;
  assert.equal(classReading.value.kind, 'class');
  if (classReading.value.kind === 'class') {
    assert.equal(classReading.value.scaleId, 'cover-2026-spring');
    assert.deepEqual([classReading.value.lower, classReading.value.upper], [5, 25]);
  }
  // Resolve the moss conflict so E2 enters the estimate. The chosen record
  // carries the c2 sedge band, which must survive as an interval.
  await journal.decide(8, choice);
  const sedge = journal.coverage(await journal.snapshot(), 'Q01-A')
    .species.find((species) => species.taxonId === 'sedge')!;
  assert.equal(sedge.intervalCensored, true);
  assert.equal(sedge.percent, null);
  // Edge stratum holds only the adjudicated E2 band 5–25 (E1 stays unresolved);
  // the whole-visit range renormalizes edge/interior weights over both strata.
  assert.equal(sedge.strata[0]!.meanLower, 5);
  assert.equal(sedge.strata[0]!.meanUpper, 25);
  assert.equal(sedge.strata[0]!.mean, null);
  assert.equal(sedge.percentLower, 17);
  assert.equal(sedge.percentUpper, 25);
  // Inner stratum has the exact 25 reading only, so it keeps a point mean.
  assert.equal(sedge.strata[1]!.mean, 25);
});

test('decision changes one cell, late evidence reopens it, archive remains reproducible', async () => {
  const storage = new MemoryJournal();
  await installTraining(storage);
  const journal = new SurveyJournal(storage, undefined, undefined, undefined, undefined, () => TRAINING_TIME);
  await assert.rejects(journal.decide(8, { ...choice, reviewerId: 'mei' }), /not qualified/);
  await assert.rejects(journal.decide(8, { ...choice, chosenId: 'observation-2' }), /observation in this cell/);
  const decision = await journal.decide(8, choice);
  assert.deepEqual(decision.observationIds, ['observation-5', 'observation-6']);
  // After adjudicating E2 on moss: E2 moss=70 (chosen), I1 moss=60. E1 stays
  // unresolved on its own inconclusive band and contributes nothing.
  const after = journal.coverage(await journal.snapshot(), 'Q01-A');
  const moss = after.species[0]!;
  assert.equal(moss.intervalCensored, false);
  assert.equal(moss.percent, 64);
  const archive = await journal.archive(9, 'Q01-A');
  assert.equal(archive.format, 'quadratfield/2');
  assert.equal(archive.throughRevision, 9);
  assert.deepEqual(archive.registers.map((register) => register.id), ['2026a', '2026b']);
  assert.deepEqual(archive.scales.map((scale) => scale.id), ['cover-2026-spring']);
  assert.ok(archive.roster.some((observer) => observer.id === 'avery'));
  await journal.observe(10, OPENING_TRIALS[3]!);
  const reopened = await new SurveyJournal(storage).snapshot();
  assert.deepEqual(journal.coverage(reopened, 'Q01-A').unresolvedCells, ['E1', 'E2']);
  assert.deepEqual(reopened.archives, [archive]);
  assert.deepEqual(calculateCoverage(archive.plan, archive.coverage.visitId, archive.observations, archive.decisions), archive.coverage);
});

test('a stale decision cannot silently attach to later observations', async () => {
  const storage = new MemoryJournal();
  await installTraining(storage);
  const journal = new SurveyJournal(storage);
  const outcomes = await Promise.allSettled([
    journal.decide(8, choice),
    journal.decide(8, { ...choice, reviewerId: 'rowan', chosenId: 'observation-5' }),
  ]);
  assert.equal(outcomes.filter((outcome) => outcome.status === 'fulfilled').length, 1);
  const rejected = outcomes.find((outcome) => outcome.status === 'rejected');
  assert.ok(rejected?.reason instanceof StaleSnapshot);
  const state = await journal.snapshot();
  assert.equal(state.revision, 9);
  assert.equal(state.decisions.length, 1);
});
