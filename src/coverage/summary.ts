import { visitLayout, type SurveyPlan } from '../design/plan';
import { evaluateVisit, type Decision } from '../review/decisions';
import { coverBounds, type CoverValue } from '../observations/cover';
import type { CoverReading, Observation } from '../observations/readings';

// A cell sample carries the original reading and the interval it supports.
// Percent readings collapse the interval to a point; class readings contribute
// the full class band, never a midpoint.
export type CellSample = {
  cellId: string;
  observationId: string;
  value: CoverValue;
  lower: number;
  upper: number;
  censored: boolean;
};

export type StratumCoverage = {
  stratumId: string;
  weight: number;
  samples: CellSample[];
  // Bounds of the stratum mean across every band-consistent reading.
  meanLower: number | null;
  meanUpper: number | null;
  // Point mean kept only when every contributing sample is an exact percentage.
  mean: number | null;
  sumLower: number;
  sumUpper: number;
};

export type SpeciesCoverage = {
  taxonId: string;
  strata: StratumCoverage[];
  percent: number | null;
  percentLower: number | null;
  percentUpper: number | null;
  // True when at least one effective sample is a cover-class band.
  intervalCensored: boolean;
};

export type Coverage = {
  visitId: string;
  plannedCells: number;
  effectiveCells: number;
  unresolvedCells: string[];
  missingCells: string[];
  species: SpeciesCoverage[];
};

function toSample(cellId: string, observationId: string, reading: CoverReading): CellSample {
  const bounds = coverBounds(reading.value);
  return {
    cellId,
    observationId,
    value: reading.value,
    lower: bounds.lower,
    upper: bounds.upper,
    censored: reading.value.kind === 'class',
  };
}

export function calculateCoverage(
  plan: SurveyPlan, visitId: string, observations: readonly Observation[], decisions: readonly Decision[],
): Coverage {
  const { cells, strata } = visitLayout(plan, visitId);
  const review = evaluateVisit(plan, visitId, observations, decisions);
  const effective = new Map(review.flatMap(({ cellId, effective }) => effective ? [[cellId, effective] as const] : []));
  const species = plan.targetTaxa.map((taxonId) => {
    const layers = strata.map(({ id: stratumId, weight }) => {
      const samples = cells.filter((cell) => cell.stratumId === stratumId).flatMap(({ id: cellId }) => {
        const entry = effective.get(cellId);
        const reading = entry?.readings.find((item) => item.taxonId === taxonId);
        return entry && reading ? [toSample(cellId, entry.id, reading)] : [];
      });
      const sumLower = samples.reduce((total, row) => total + row.lower, 0);
      const sumUpper = samples.reduce((total, row) => total + row.upper, 0);
      const censored = samples.some((row) => row.censored);
      return {
        stratumId,
        weight,
        samples,
        sumLower,
        sumUpper,
        meanLower: samples.length ? sumLower / samples.length : null,
        meanUpper: samples.length ? sumUpper / samples.length : null,
        // Exact-only strata retain the historical point estimate.
        mean: samples.length && !censored ? sumLower / samples.length : null,
      };
    });
    const participating = layers.filter((layer) => layer.samples.length > 0);
    const weight = participating.reduce((total, layer) => total + layer.weight, 0);
    const combine = (pick: (layer: StratumCoverage) => number) => weight > 0
      ? participating.reduce((total, layer) => total + pick(layer) * (layer.weight / weight), 0)
      : null;
    const percentLower = combine((layer) => layer.meanLower ?? 0);
    const percentUpper = combine((layer) => layer.meanUpper ?? 0);
    const intervalCensored = participating.some((layer) => layer.samples.some((row) => row.censored));
    return {
      taxonId,
      strata: layers,
      intervalCensored,
      percentLower,
      percentUpper,
      // The point estimate is only reported when no band contributes.
      percent: intervalCensored ? null : combine((layer) => layer.mean ?? 0),
    };
  });
  return {
    visitId,
    plannedCells: cells.length,
    effectiveCells: effective.size,
    unresolvedCells: review.filter((cell) => !cell.effective && cell.disputes.length > 0).map((cell) => cell.cellId),
    missingCells: review.filter((cell) => cell.observations.length === 0).map((cell) => cell.cellId),
    species,
  };
}
