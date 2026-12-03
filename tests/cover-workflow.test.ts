import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIELD_PLAN } from '../src/design/plan';
import { MemoryJournal } from '../src/journal/memory';
import { SurveyJournal } from '../src/journal/survey';
import { trainingFix } from '../src/marking/origin';
import { TRAINING_TIME } from '../src/journal/training';

const quadrat = FIELD_PLAN.quadrats[0]!;

async function openNotebook() {
  const journal = new SurveyJournal(new MemoryJournal(), undefined, undefined, undefined, undefined, () => TRAINING_TIME);
  await journal.mark(0, quadrat.id, trainingFix(quadrat, TRAINING_TIME));
  return journal;
}

test('a class walkthrough and a percentage re-read share one cell, never two effective units', async () => {
  const journal = await openNotebook();
  // Quick walkthrough first (all classes), then an exact re-read by another
  // observer at the same cell.
  await journal.observe(1, {
    visitId: 'Q01-A', cellId: 'E1', observerId: 'jules', taxonomyId: '2026b',
    fields: { VM: 'c3', RS: 'c2', CL: 'c0' },
  });
  await journal.observe(2, {
    visitId: 'Q01-A', cellId: 'E1', observerId: 'mei', taxonomyId: '2026a',
    fields: { M1: '60', S1: '20', F1: '0' },
  });
  const state = await journal.snapshot();
  const review = journal.review(state, 'Q01-A');
  const e1 = review.find((cell) => cell.cellId === 'E1')!;
  assert.equal(e1.observations.length, 2);
  // c3 = 25–50 vs 60: min gap 10, max gap 35 at a 15-point threshold -> uncertain.
  assert.deepEqual(e1.uncertainTaxa, ['moss']);
  assert.equal(e1.effective, undefined);
  // The coverage engine must not silently pick a midpoint and count the cell.
  const coverage = journal.coverage(state, 'Q01-A');
  const moss = coverage.species[0]!;
  assert.deepEqual(moss.strata[0]!.samples, []);
  assert.equal(coverage.effectiveCells, 0);
  assert.deepEqual(coverage.unresolvedCells, ['E1']);

  // A reviewer adjudicates the original records; afterwards exactly one cell
  // (not one per observation) enters the estimate.
  await journal.decide(3, {
    visitId: 'Q01-A', cellId: 'E1', reviewerId: 'avery',
    chosenId: 'observation-2', reason: 'Band walkthrough confirmed on site',
  });
  const decided = journal.coverage(await journal.snapshot(), 'Q01-A');
  assert.equal(decided.effectiveCells, 1);
  const chosen = decided.species[0]!.strata[0]!.samples[0]!;
  assert.equal(chosen.cellId, 'E1');
  assert.equal(chosen.censored, true);
  assert.deepEqual([chosen.lower, chosen.upper], [25, 50]);
});

test('a later class standard re-bands the same label without rewriting old records', async () => {
  const journal = await openNotebook();
  // Opening visit under the spring standard.
  await journal.observe(1, {
    visitId: 'Q01-A', cellId: 'I1', observerId: 'jules', taxonomyId: '2026b',
    fields: { VM: 'c2', RS: 'c1', CL: 'c0' },
  });
  // Summer revisit under the summer standard: c2 now means 15–35, not 5–25.
  await journal.observe(2, {
    visitId: 'Q01-B', cellId: 'E1', observerId: 'mei', taxonomyId: '2026b',
    fields: { VM: 'c2', RS: '45', CL: '0' },
  });
  const state = await journal.snapshot();
  const spring = state.observations[0]!;
  const summer = state.observations[1]!;
  assert.equal(spring.scaleId, 'cover-2026-spring');
  assert.equal(summer.scaleId, 'cover-2026-summer');
  const springBand = spring.readings[0]!.value;
  const summerBand = summer.readings[0]!.value;
  assert.ok(springBand.kind === 'class' && summerBand.kind === 'class');
  if (springBand.kind === 'class' && summerBand.kind === 'class') {
    assert.deepEqual([springBand.lower, springBand.upper], [5, 25]);
    assert.deepEqual([summerBand.lower, summerBand.upper], [15, 35]);
  }
});

test('an observation cannot claim a class from the wrong standard or a future scale', async () => {
  const journal = await openNotebook();
  await assert.rejects(journal.observe(1, {
    visitId: 'Q01-A', cellId: 'E1', observerId: 'jules', taxonomyId: '2026b',
    scaleId: 'cover-2026-summer',
    fields: { VM: 'c2', RS: 'c1', CL: 'c0' },
  }), /did not take effect/);
  await assert.rejects(journal.observe(1, {
    visitId: 'Q01-A', cellId: 'E1', observerId: 'jules', taxonomyId: '2026b',
    fields: { VM: 'c9', RS: 'c1', CL: 'c0' },
  }), /cover class/);
});
