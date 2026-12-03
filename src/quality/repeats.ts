import { visitLayout, type SurveyPlan } from '../design/plan';
import type { CoverReading, Observation } from '../observations/readings';
import { coverGap, gapLabel, thresholdVerdict, type ThresholdVerdict } from '../observations/cover';

export type PairReading = {
  taxonId: string;
  firstPercent: number | null;
  secondPercent: number | null;
  minimumGap: number;
  maximumGap: number;
  gapText: string;
  verdict: ThresholdVerdict;
  // Kept for existing exports that filter on a boolean threshold flag.
  exceedsThreshold: boolean;
  uncertain: boolean;
};

export type RepeatPair = {
  cellId: string;
  stratumId: string;
  first: Observation;
  second: Observation;
  differentObservers: boolean;
  readings: PairReading[];
};

export type RepeatQuery = {
  scope: 'cross-observer' | 'same-observer' | 'all';
  taxonId?: string;
  stratumId?: string;
  includeAgreements: boolean;
};

export function collectPairs(
  plan: SurveyPlan,
  observations: readonly Observation[],
  visitId: string,
  query: RepeatQuery,
): RepeatPair[] {
  const { cells } = visitLayout(plan, visitId);
  const byCell = new Map<string, Observation[]>();
  const selected = new Set(cells.filter((cell) => !query.stratumId || cell.stratumId === query.stratumId)
    .map((cell) => cell.id));
  for (const observation of observations) {
    if (observation.visitId !== visitId || !selected.has(observation.cellId)) continue;
    const entries = byCell.get(observation.cellId) ?? [];
    entries.push(observation);
    byCell.set(observation.cellId, entries);
  }
  const taxa = plan.targetTaxa.filter((taxonId) => !query.taxonId || taxonId === taxonId);
  const results: RepeatPair[] = [];
  for (const cell of cells) {
    const entries = byCell.get(cell.id) ?? [];
    for (const [index, first] of entries.entries()) {
      for (let right = index + 1; right < entries.length; right++) {
        const second = entries[right]!;
        const differentObservers = first.observerId !== second.observerId;
        if (query.scope === 'cross-observer' && !differentObservers) continue;
        if (query.scope === 'same-observer' && differentObservers) continue;
        const readings = compareReadings(first, second, taxa, plan.conflictPoints);
        if (readings.length === 0 || (!query.includeAgreements
          && !readings.some((row) => row.exceedsThreshold || row.uncertain))) {
          continue;
        }
        results.push({ cellId: cell.id, stratumId: cell.stratumId, first, second, differentObservers, readings });
      }
    }
  }
  return results;
}

const pointPercent = (reading: CoverReading | undefined): number | null =>
  reading && reading.value.kind === 'percent' ? reading.value.percent : null;

function compareReadings(first: Observation, second: Observation, taxa: readonly string[], threshold: number) {
  const values = (entry: Observation) => new Map(entry.readings.map((reading) => [reading.taxonId, reading]));
  const a = values(first);
  const b = values(second);
  return taxa.flatMap((taxonId): PairReading[] => {
    const firstReading = a.get(taxonId);
    const secondReading = b.get(taxonId);
    if (!firstReading || !secondReading) return [];
    const gap = coverGap(firstReading.value, secondReading.value);
    const verdict = thresholdVerdict(firstReading.value, secondReading.value, threshold);
    return [{
      taxonId,
      firstPercent: pointPercent(firstReading),
      secondPercent: pointPercent(secondReading),
      minimumGap: gap.minimumGap,
      maximumGap: gap.maximumGap,
      gapText: gapLabel(gap),
      verdict,
      exceedsThreshold: verdict === 'exceeds',
      uncertain: verdict === 'uncertain',
    }];
  });
}
