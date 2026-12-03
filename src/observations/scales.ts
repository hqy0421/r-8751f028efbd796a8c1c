// Cover-class standards. A class is a closed cover interval [lower, upper].
// Every version is retained for the life of the notebook: an observation keeps
// the scale version in force when it was taken, so re-reading an old report always
// explains a class against its original measurement bands.

export type CoverClass = {
  id: string;
  label: string;
  lower: number;
  upper: number;
};

export type CoverScale = {
  id: string;
  label: string;
  validFrom: string;
  classes: readonly CoverClass[];
};

export const COVER_SCALES: readonly CoverScale[] = [
  {
    id: 'cover-2025-spring',
    label: '2025 spring band standard',
    validFrom: '2025-01-01',
    classes: [
      { id: 'c0', label: 'C0 absent/trace', lower: 0, upper: 1 },
      { id: 'c1', label: 'C1 sparse', lower: 1, upper: 10 },
      { id: 'c2', label: 'C2 low', lower: 10, upper: 25 },
      { id: 'c3', label: 'C3 moderate', lower: 25, upper: 50 },
      { id: 'c4', label: 'C4 high', lower: 50, upper: 75 },
      { id: 'c5', label: 'C5 dominant', lower: 75, upper: 100 },
    ],
  },
  {
    id: 'cover-2026-spring',
    label: '2026 spring band standard',
    validFrom: '2026-01-01',
    classes: [
      { id: 'c0', label: 'C0 absent/trace', lower: 0, upper: 1 },
      { id: 'c1', label: 'C1 sparse', lower: 1, upper: 5 },
      { id: 'c2', label: 'C2 low', lower: 5, upper: 25 },
      { id: 'c3', label: 'C3 moderate', lower: 25, upper: 50 },
      { id: 'c4', label: 'C4 high', lower: 50, upper: 75 },
      { id: 'c5', label: 'C5 dominant', lower: 75, upper: 100 },
    ],
  },
  {
    id: 'cover-2026-summer',
    label: '2026 summer band standard',
    validFrom: '2026-07-01',
    classes: [
      { id: 'c0', label: 'C0 absent/trace', lower: 0, upper: 2 },
      { id: 'c1', label: 'C1 sparse', lower: 2, upper: 15 },
      { id: 'c2', label: 'C2 low', lower: 15, upper: 35 },
      { id: 'c3', label: 'C3 moderate', lower: 35, upper: 65 },
      { id: 'c4', label: 'C4 high', lower: 65, upper: 90 },
      { id: 'c5', label: 'C5 dominant', lower: 90, upper: 100 },
    ],
  },
];

export class CoverScaleError extends Error {}

export function scaleInForce(scales: readonly CoverScale[], date: string): CoverScale {
  const eligible = scales
    .filter((scale) => scale.validFrom <= date)
    .sort((a, b) => b.validFrom.localeCompare(a.validFrom));
  const current = eligible[0];
  if (!current) throw new CoverScaleError(`No cover-class standard is in force for ${date}.`);
  return current;
}

export function requireScale(scales: readonly CoverScale[], scaleId: string): CoverScale {
  const scale = scales.find((candidate) => candidate.id === scaleId);
  if (!scale) throw new CoverScaleError(`Unknown cover-class standard: ${scaleId}`);
  return scale;
}

export function requireClass(scale: CoverScale, classId: string): CoverClass {
  const band = scale.classes.find((candidate) => candidate.id === classId);
  if (!band) throw new CoverScaleError(`Class ${classId} is not defined by ${scale.label}.`);
  return band;
}

// A scale may only back an observation taken on or after its effective date.
// Older observations keep their own (older) scale even when a newer one exists.
export function ensureScaleApplicable(scale: CoverScale, observedOn: string): void {
  if (scale.validFrom > observedOn) {
    throw new CoverScaleError(`${scale.label} did not take effect until ${scale.validFrom}.`);
  }
}

export function describeClass(scale: CoverScale, classId: string): string {
  const band = requireClass(scale, classId);
  return `${band.label} (${band.lower}–${band.upper}%)`;
}
