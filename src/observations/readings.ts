import { requiredById, visitLayout, type SurveyPlan } from '../design/plan';
import type { Origin } from '../marking/origin';
import {
  requireQualified,
  type Observer,
  type Taxonomy,
} from '../taxonomy/register';
import {
  classCover,
  type CoverValue,
} from './cover';
import {
  ensureScaleApplicable,
  requireScale,
  scaleInForce,
  type CoverScale,
} from './scales';

export type CoverReading = { code: string; taxonId: string; value: CoverValue };

export type Observation = {
  id: string;
  visitId: string;
  cellId: string;
  originId: string;
  observerId: string;
  taxonomyId: string;
  // The scale standard offered to the observer for this record. Class readings
  // are always interpreted against this frozen version, never a later standard.
  scaleId: string;
  enteredAt: string;
  readings: readonly CoverReading[];
};

// A field draft carries one cell per taxon: either a percent string or a class id.
// An entry may be blank only when the other taxon rows are filled; the quick
// walkthrough records classes for every target taxon, so a complete class record
// is the supported fast path.
export type ObservationDraft = Pick<Observation, 'visitId' | 'cellId' | 'observerId' | 'taxonomyId'>
  & { scaleId?: string; fields: Readonly<Record<string, string>> };

const PERCENT_PATTERN = /^(?:\d+(?:\.\d+)?|\.\d+)$/;

export function recordObservation(
  plan: SurveyPlan, roster: readonly Observer[], registers: readonly Taxonomy[],
  scales: readonly CoverScale[], origins: readonly Origin[], draft: ObservationDraft,
  id: string, enteredAt: string,
): Observation {
  const { visit, quadrat, cells } = visitLayout(plan, draft.visitId);
  requiredById(cells, draft.cellId, 'cell in this quadrat');
  const origin = origins.find((candidate) => candidate.quadratId === quadrat.id);
  if (!origin) throw new Error('Mark the quadrat origin before recording an observation.');
  requireQualified(roster, draft.observerId, 'observer', visit.observedOn);
  const taxonomy = requiredById(registers, draft.taxonomyId, 'taxonomic register');
  const scale = draft.scaleId
    ? requireScale(scales, draft.scaleId)
    : scaleInForce(scales, visit.observedOn);
  ensureScaleApplicable(scale, visit.observedOn);
  const { visitId, cellId, observerId, taxonomyId } = draft;
  return {
    id, visitId, cellId, observerId, taxonomyId, scaleId: scale.id, originId: origin.id, enteredAt,
    readings: readCover(taxonomy, scales, scale.id, draft.fields),
  };
}

export function readCover(
  taxonomy: Taxonomy, scales: readonly CoverScale[], scaleId: string,
  fields: Readonly<Record<string, string>>,
): CoverReading[] {
  const taxaByCode = new Map(taxonomy.taxa.map((taxon) => [taxon.code, taxon]));
  if (Object.keys(fields).some((code) => !taxaByCode.has(code))) {
    throw new Error('A reading contains a code outside the selected register.');
  }
  const scale = requireScale(scales, scaleId);
  const classIds = new Set(scale.classes.map((band) => band.id));
  const readings: CoverReading[] = [];
  for (const taxon of taxonomy.taxa) {
    const raw = fields[taxon.code]?.trim();
    if (!raw) continue;
    readings.push({ code: taxon.code, taxonId: taxon.id, value: parseCover(raw, taxon, scale, classIds) });
  }
  if (readings.length === 0) {
    throw new Error('Enter at least one percentage or cover class.');
  }
  return readings;
}

function parseCover(
  raw: string, taxon: Taxonomy['taxa'][number], scale: CoverScale, classIds: ReadonlySet<string>,
): CoverValue {
  if (PERCENT_PATTERN.test(raw)) {
    const percent = Number(raw);
    if (percent > 100) throw new Error(`Enter a percentage from 0 to 100 for ${taxon.code}.`);
    return { kind: 'percent', percent };
  }
  if (!classIds.has(raw)) {
    throw new Error(`Enter a percentage 0–100 or a ${scale.id} cover class (${[...classIds].join(', ')}) for ${taxon.code}.`);
  }
  return classCover([scale], scale.id, raw);
}
