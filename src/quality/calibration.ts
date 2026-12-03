import type { CoverReading } from '../observations/readings';
import type { RepeatPair } from './repeats';

export type CalibrationRow = {
  firstObserver: string;
  secondObserver: string;
  taxonId: string;
  comparisons: number;
  aboveThreshold: number;
  uncertain: number;
  cells: number;
  meanDifference: number;
  largestDifference: number;
  meanSignedDifference: number;
};

type Distribution = {
  firstObserver: string;
  secondObserver: string;
  taxonId: string;
  cellIds: Set<string>;
  comparisons: number;
  aboveThreshold: number;
  uncertain: number;
  total: number;
  signed: number;
  largest: number;
};

// Crew-level diagnostics need a single signed number per pair. Point readings
// give an exact difference; class readings contribute band centres here, which
// is an approximation used only for calibration summaries, never for cell
// adjudication or coverage.
function centre(reading: CoverReading): number {
  return reading.value.kind === 'percent'
    ? reading.value.percent
    : (reading.value.lower + reading.value.upper) / 2;
}

export function summarizeCalibration(pairs: readonly RepeatPair[]): CalibrationRow[] {
  const distributions = new Map<string, Distribution>();
  for (const pair of pairs) {
    const left = pair.first.observerId;
    const right = pair.second.observerId;
    const reverse = left > right;
    const [firstObserver, secondObserver] = reverse ? [right, left] : [left, right];
    for (const entry of pair.readings) {
      const key = JSON.stringify([firstObserver, secondObserver, entry.taxonId]);
      let group = distributions.get(key);
      if (!group) {
        group = {
          firstObserver,
          secondObserver,
          taxonId: entry.taxonId,
          cellIds: new Set<string>(),
          comparisons: 0,
          aboveThreshold: 0,
          uncertain: 0,
          total: 0,
          signed: 0,
          largest: 0,
        };
        distributions.set(key, group);
      }
      const firstReading = pair.first.readings.find((row) => row.taxonId === entry.taxonId);
      const secondReading = pair.second.readings.find((row) => row.taxonId === entry.taxonId);
      const gapMidpoint = (entry.minimumGap + entry.maximumGap) / 2;
      let shift = 0;
      if (firstReading && secondReading) {
        shift = centre(secondReading) - centre(firstReading);
        if (reverse) shift = -shift;
      }
      group.cellIds.add(pair.cellId);
      group.comparisons++;
      if (entry.exceedsThreshold) group.aboveThreshold++;
      if (entry.uncertain) group.uncertain++;
      group.total += gapMidpoint;
      group.signed += shift;
      group.largest = Math.max(group.largest, entry.maximumGap);
    }
  }
  const rows: CalibrationRow[] = Array.from(distributions.values(), (group): CalibrationRow => ({
    firstObserver: group.firstObserver,
    secondObserver: group.secondObserver,
    taxonId: group.taxonId,
    comparisons: group.comparisons,
    aboveThreshold: group.aboveThreshold,
    uncertain: group.uncertain,
    cells: group.cellIds.size,
    meanDifference: group.total / group.comparisons,
    largestDifference: group.largest,
    meanSignedDifference: group.signed / group.comparisons,
  }));
  rows.sort((a, b) =>
    (b.aboveThreshold + b.uncertain) - (a.aboveThreshold + a.uncertain)
    || b.largestDifference - a.largestDifference
    || a.taxonId.localeCompare(b.taxonId)
    || a.firstObserver.localeCompare(b.firstObserver)
    || a.secondObserver.localeCompare(b.secondObserver));
  return rows;
}
