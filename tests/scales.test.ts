import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coverGap, thresholdVerdict } from '../src/observations/cover';
import { classCover } from '../src/observations/cover';
import {
  COVER_SCALES,
  CoverScaleError,
  describeClass,
  ensureScaleApplicable,
  requireClass,
  scaleInForce,
} from '../src/observations/scales';

const spring2026 = COVER_SCALES.find((scale) => scale.id === 'cover-2026-spring')!;
const summer2026 = COVER_SCALES.find((scale) => scale.id === 'cover-2026-summer')!;

test('the standard in force depends on the visit date and older versions stay available', () => {
  assert.equal(scaleInForce(COVER_SCALES, '2026-06-10').id, 'cover-2026-spring');
  assert.equal(scaleInForce(COVER_SCALES, '2026-07-01').id, 'cover-2026-summer');
  assert.equal(scaleInForce(COVER_SCALES, '2025-06-01').id, 'cover-2025-spring');
  assert.throws(() => scaleInForce(COVER_SCALES, '2024-12-31'), CoverScaleError);
});

test('a newer standard cannot backdate an older observation', () => {
  assert.doesNotThrow(() => ensureScaleApplicable(spring2026, '2026-06-10'));
  assert.throws(() => ensureScaleApplicable(summer2026, '2026-06-10'), /did not take effect/);
});

test('classes are closed bands and resolve by id against their own standard', () => {
  const c2 = requireClass(spring2026, 'c2');
  assert.deepEqual([c2.lower, c2.upper], [5, 25]);
  assert.throws(() => requireClass(summer2026, 'c9'), CoverScaleError);
  assert.match(describeClass(spring2026, 'c2'), /5–25%/);
});

test('a class versus a percentage yields a three-valued threshold verdict', () => {
  const band = classCover(COVER_SCALES, 'cover-2026-spring', 'c2'); // 5–25
  // 33% re-read: possible gaps 8..28 against a 15-point threshold -> uncertain.
  assert.equal(thresholdVerdict(band, { kind: 'percent', percent: 33 }, 15), 'uncertain');
  // 60% re-read: smallest possible gap is 35, always beyond 15 -> exceeds.
  assert.equal(thresholdVerdict(band, { kind: 'percent', percent: 60 }, 15), 'exceeds');
  // 10% re-read: largest possible gap is 15, threshold is strict-greater -> within.
  assert.equal(thresholdVerdict(band, { kind: 'percent', percent: 10 }, 15), 'within');
  const gap = coverGap(band, { kind: 'percent', percent: 33 });
  assert.deepEqual([gap.minimumGap, gap.maximumGap], [8, 28]);
});

test('two exact percentages keep the original strict-greater point semantics', () => {
  const a = { kind: 'percent', percent: 50 } as const;
  const b = { kind: 'percent', percent: 65 } as const;
  assert.equal(thresholdVerdict(a, b, 15), 'within');
  assert.equal(thresholdVerdict(a, { kind: 'percent', percent: 66 }, 15), 'exceeds');
});

test('two overlapping bands can be inconclusive even when their centres differ', () => {
  const springC3 = classCover(COVER_SCALES, 'cover-2026-spring', 'c3'); // 25–50
  const summerC2 = classCover(COVER_SCALES, 'cover-2026-summer', 'c2'); // 15–35
  // Bands overlap on 25–35: minimum gap 0, maximum gap 35 -> uncertain at 15.
  assert.equal(thresholdVerdict(springC3, summerC2, 15), 'uncertain');
});
