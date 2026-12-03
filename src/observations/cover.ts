// Cover values and threshold comparisons.
//
// A reading is either an exact percentage or a cover class resolved against the
// scale version in force when the observation was taken. A class is carried as
// the whole band it represents — the app never substitutes the band midpoint,
// because that would invent precision the field record does not contain.

import { requireClass, requireScale, type CoverScale } from './scales';

export type PercentCover = { kind: 'percent'; percent: number };
export type ClassCover = { kind: 'class'; scaleId: string; classId: string; lower: number; upper: number };
export type CoverValue = PercentCover | ClassCover;

export type CoverBounds = { lower: number; upper: number };

// Threshold verdicts are three-valued on purpose: when part of a band sits inside
// the review threshold and part outside it, the evidence is uncertain rather than
// a conflict or an agreement.
export type ThresholdVerdict = 'within' | 'exceeds' | 'uncertain';

export type CoverGap = {
  minimumGap: number;
  maximumGap: number;
};

export function classCover(scales: readonly CoverScale[], scaleId: string, classId: string): ClassCover {
  const scale = requireScale(scales, scaleId);
  const band = requireClass(scale, classId);
  return { kind: 'class', scaleId, classId, lower: band.lower, upper: band.upper };
}

export function coverBounds(value: CoverValue): CoverBounds {
  return value.kind === 'percent'
    ? { lower: value.percent, upper: value.percent }
    : { lower: value.lower, upper: value.upper };
}

// The full set of gaps two cover values can produce. Exact values give a single
// point gap; a class band gives the interval of gaps any value in the band could
// produce against the other reading.
export function coverGap(left: CoverValue, right: CoverValue): CoverGap {
  const a = coverBounds(left);
  const b = coverBounds(right);
  const candidates = [
    Math.abs(a.lower - b.lower),
    Math.abs(a.lower - b.upper),
    Math.abs(a.upper - b.lower),
    Math.abs(a.upper - b.upper),
  ];
  return { minimumGap: Math.min(...candidates), maximumGap: Math.max(...candidates) };
}

// Applies the configured review threshold using the existing strict-greater rule
// for exact readings. A band whose every possible gap exceeds the threshold is a
// definite exceedance; a band whose every possible gap stays within it is a
// definite agreement; anything else is uncertain evidence.
export function thresholdVerdict(
  left: CoverValue, right: CoverValue, thresholdPoints: number,
): ThresholdVerdict {
  const { minimumGap, maximumGap } = coverGap(left, right);
  if (minimumGap > thresholdPoints) return 'exceeds';
  if (maximumGap <= thresholdPoints) return 'within';
  return 'uncertain';
}

export function gapLabel(gap: CoverGap): string {
  return gap.minimumGap === gap.maximumGap
    ? gap.minimumGap.toFixed(1)
    : `${gap.minimumGap.toFixed(1)}–${gap.maximumGap.toFixed(1)}`;
}

export function formatCover(value: CoverValue): string {
  return value.kind === 'percent'
    ? `${value.percent}%`
    : `${value.classId} ${value.lower}–${value.upper}%`;
}
