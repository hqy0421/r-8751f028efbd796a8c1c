import assert from 'node:assert/strict';
import { test } from 'node:test';
import { campaignRollup, effortForVisits } from '../src/coverage/dashboard';
import { FIELD_PLAN } from '../src/design/plan';
import { campaignTable, calibrationPairsTable, csvCell } from '../src/evidence/delimited';
import { describeHistory, type Kind } from '../src/evidence/history';
import { inspectionTrail } from '../src/evidence/relationships';
import { MemoryJournal } from '../src/journal/memory';
import { SurveyJournal } from '../src/journal/survey';
import { installTraining, OPENING_TRIALS, TRAINING_TIME } from '../src/journal/training';
import { fieldGeoJson } from '../src/marking/geodata';
import { buildSurveyMap, stackMarkers } from '../src/marking/layout';
import { walkOrder } from '../src/marking/route';
import { buildSchedule } from '../src/operations/schedule';
import { summarizeCalibration } from '../src/quality/calibration';
import { inspectVisit } from '../src/quality/inspection';
import { collectPairs } from '../src/quality/repeats';
import { catalogForVisit, visitDirectory } from '../src/taxonomy/directory';

const visitId = 'Q01-A';
const kinds: Kind[] = ['observation', 'decision', 'origin', 'archive'];

async function training() {
  const storage = new MemoryJournal();
  await installTraining(storage);
  return new SurveyJournal(storage, undefined, undefined, undefined, undefined, () => TRAINING_TIME);
}

test('worklist filters by date, quadrat and current review status', async () => {
  const journal = await training();
  const state = await journal.snapshot();
  const schedule = buildSchedule(FIELD_PLAN, state, { filter: 'review', search: 'opening alder' });
  assert.equal(schedule.matching, 1);
  assert.deepEqual(schedule.days[0]?.visits.map((row) => row.visit.id), [visitId]);
  // E1 is inconclusive (class band straddles the threshold) and E2 is a
  // definite conflict; both keep the visit in the review queue.
  assert.equal(schedule.days[0]?.needsReview, 2);
  assert.equal(schedule.days[0]?.remainingCells, 1);
  assert.equal(buildSchedule(FIELD_PLAN, state, { filter: 'review', siteId: 'Q02' }).matching, 0);
  assert.throws(() => buildSchedule(FIELD_PLAN, state, { filter: 'all', since: '2026-02-30' }), /calendar/);
});

test('layout preserves planned offsets and separates a route for unresolved cells', async () => {
  const journal = await training();
  const state = await journal.snapshot();
  const map = buildSurveyMap(FIELD_PLAN, state, visitId);
  assert.equal(map.recorded, true);
  // Both the inconclusive E1 and the conflicting E2 need a field revisit.
  // Starting at E1 visits E1 first (zero-length leg), then E2 two metres north.
  const fromE1 = walkOrder(map.points, 'conflict', 'E1');
  assert.deepEqual(fromE1.legs.map((row) => row.stop.id), ['E1', 'E2']);
  assert.equal(fromE1.distanceM, 2);
  const fromInner = walkOrder(map.points, 'conflict', 'I1');
  assert.deepEqual(fromInner.legs.map((row) => row.stop.id).sort(), ['E1', 'E2']);
  const geo = fieldGeoJson(map, visitId);
  assert.equal(geo.features[0]?.properties.cell, 'E1');
  const firstLongitude = geo.features[0]?.geometry?.coordinates[0];
  assert.ok(firstLongitude !== undefined);
  assert.ok(Math.abs(firstLongitude - FIELD_PLAN.quadrats[0]!.center.longitude) < 1e-10);
  const point = map.points[0]!;
  assert.equal(stackMarkers([point, { ...point, id: 'alias' }])[0]?.points.length, 2);
  const unmarked = buildSurveyMap(FIELD_PLAN, state, 'Q02-A');
  assert.ok(fieldGeoJson(unmarked, 'Q02-A').features.every((feature) => feature.geometry === null));
});

test('calibration keeps exact signed differences and flags inconclusive band gaps', async () => {
  const journal = await training();
  const state = await journal.snapshot();
  const pairs = collectPairs(FIELD_PLAN, state.observations, visitId, {
    scope: 'cross-observer',
    taxonId: 'moss',
    includeAgreements: false,
  });
  const cells = pairs.map((pair) => pair.cellId).sort();
  assert.deepEqual(cells, ['E1', 'E2']);
  const e2 = pairs.find((pair) => pair.cellId === 'E2')!;
  const row = summarizeCalibration(pairs)[0];
  assert.equal(row?.firstObserver, 'jules');
  assert.equal(row?.secondObserver, 'mei');
  // The E2 point-vs-point pair still yields its exact signed difference.
  assert.equal(e2.readings[0]?.verdict, 'exceeds');
  assert.equal(e2.readings[0]?.minimumGap, 20);
  // The E1 class band can gap the 33% re-read by anywhere from 8 to 28 points.
  const e1 = pairs.find((pair) => pair.cellId === 'E1')!;
  assert.equal(e1.readings[0]?.verdict, 'uncertain');
  assert.equal(e1.readings[0]?.minimumGap, 8);
  assert.equal(e1.readings[0]?.maximumGap, 28);
  assert.match(calibrationPairsTable(visitId, 'cross-observer', pairs), /uncertain/);
});

test('history cursor and reading citations distinguish earlier decisions from active entries', async () => {
  const journal = await training();
  const draft = { visitId, cellId: 'E2', reviewerId: 'avery', chosenId: 'observation-6', reason: 'Field notes checked' };
  await journal.decide(8, draft);
  await journal.archive(9, visitId);
  await journal.observe(10, OPENING_TRIALS[3]!);
  const state = await journal.snapshot();
  const first = describeHistory(state.rows, journal.plan, journal.roster, { kinds, visitId, limit: 3 });
  assert.deepEqual(first.entries.map((row) => row.revision), [11, 10, 9]);
  const second = describeHistory(state.rows, journal.plan, journal.roster, {
    kinds, visitId, limit: 3, throughRevision: first.nextThrough,
  });
  assert.deepEqual(second.entries.map((row) => row.revision), [7, 6, 5]);
  const trail = inspectionTrail(journal.plan, state, { visitId, cellId: 'E2', citedOnly: true });
  const selected = trail.find((row) => row.record.id === 'observation-6');
  assert.equal(selected?.role, 'awaiting-review');
  assert.equal(selected?.citedBy[0]?.active, false);
  assert.equal(selected?.archivedIn[0]?.contributed, true);
});

test('campaign filing, qualifications and inspection use the visit and evidence scope', async () => {
  const journal = await training();
  await journal.archive(8, visitId);
  await journal.observe(9, OPENING_TRIALS[3]!);
  const state = await journal.snapshot();
  const live = campaignRollup(journal.plan, state, { source: 'live' });
  const archived = campaignRollup(journal.plan, state, { source: 'last-archive' });
  const open = live.visits.find((entry) => entry.visit.id === visitId);
  const filed = archived.visits.find((entry) => entry.visit.id === visitId);
  assert.equal(open?.rawCount, 7);
  assert.equal(filed?.rawCount, 6);
  assert.match(campaignTable(archived), /Q01-B,2026-08-18,No filed report,moss,,,,false,,,,,,/);
  const effort = effortForVisits(state, journal.roster, archived, 'last-archive');
  assert.equal(effort.reduce((total, row) => total + row.readings, 0), 6);
  assert.equal(visitDirectory(journal.roster, state, 'Q01-B', '2026-08-18')
    .find((person) => person.id === 'sam')?.available, false);
  assert.equal(catalogForVisit(journal.plan, journal.registers, state, 'Q01-B')
    .find((entry) => entry.id === '2026a')?.observations, 0);
  const report = inspectVisit({
    plan: journal.plan, state, visitId, roster: journal.roster,
    registers: journal.registers, scales: journal.scales,
  });
  assert.ok(report.issues.some((issue) => issue.code === 'recheck' && issue.cellId === 'E2'));
  assert.ok(report.issues.some((issue) => issue.code === 'inconclusive' && issue.cellId === 'E1'));
  assert.ok(report.issues.some((issue) => issue.code === 'filed-before-new-evidence'
    && issue.references.includes('observation-10')));
  assert.equal(csvCell('=2+2'), "'=2+2");
  assert.equal(csvCell('a,"b"'), '"a,""b"""');
});
