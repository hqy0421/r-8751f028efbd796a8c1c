import { requiredById, visitLayout, type SurveyPlan } from '../design/plan';
import type { CoverReading, Observation } from '../observations/readings';
import { thresholdVerdict, type ThresholdVerdict } from '../observations/cover';
import { requireQualified, type Observer } from '../taxonomy/register';

export type Decision = {
  id: string;
  visitId: string;
  cellId: string;
  reviewerId: string;
  chosenId: string;
  observationIds: readonly string[];
  reason: string;
  enteredAt: string;
};
export type DecisionDraft = Pick<Decision, 'visitId' | 'cellId' | 'reviewerId' | 'chosenId' | 'reason'>;

// A taxon in review can agree, disagree beyond doubt, or sit on uncertain
// evidence: some cover values inside a class band would pass the review
// threshold while others would fail it. Uncertain taxa block an automatic
// effective reading just like definite conflicts do.
export type TaxonDispute = {
  taxonId: string;
  verdict: ThresholdVerdict;
  detail: string;
};

export type CellReview = {
  cellId: string;
  observations: readonly Observation[];
  conflictTaxa: readonly string[];
  uncertainTaxa: readonly string[];
  disputes: readonly TaxonDispute[];
  effective?: Observation;
  decision?: Decision;
};

function readingByTaxon(observation: Observation): Map<string, CoverReading> {
  return new Map(observation.readings.map((item) => [item.taxonId, item]));
}

function comparePair(a: Observation, b: Observation, plan: SurveyPlan): TaxonDispute[] {
  const first = readingByTaxon(a);
  const second = readingByTaxon(b);
  return plan.targetTaxa.flatMap((taxon): TaxonDispute[] => {
    const left = first.get(taxon);
    const right = second.get(taxon);
    // A taxon missing from either repeat cannot be compared and stays open.
    if (!left || !right) {
      return [{ taxonId: taxon, verdict: 'exceeds', detail: 'missing from one repeat' }];
    }
    const verdict = thresholdVerdict(left.value, right.value, plan.conflictPoints);
    if (verdict === 'within') return [];
    return [{
      taxonId: taxon,
      verdict,
      detail: verdict === 'uncertain'
        ? 'the class band straddles the review threshold'
        : 'every possible gap exceeds the review threshold',
    }];
  });
}

export function evaluateVisit(
  plan: SurveyPlan, visitId: string, allObservations: readonly Observation[],
  allDecisions: readonly Decision[],
): CellReview[] {
  const { cells } = visitLayout(plan, visitId);
  const observations = allObservations.filter((item) => item.visitId === visitId);
  const decisions = allDecisions.filter((item) => item.visitId === visitId);
  return cells.map(({ id: cellId }) => {
    const entries = observations.filter((item) => item.cellId === cellId);
    const disputesById = new Map<string, TaxonDispute>();
    entries.forEach((a, index) => {
      for (const b of entries.slice(index + 1)) {
        if (a.observerId !== b.observerId) {
          for (const dispute of comparePair(a, b, plan)) {
            // A definite exceedance outranks an earlier uncertain finding.
            const previous = disputesById.get(dispute.taxonId);
            if (!previous || (previous.verdict !== 'exceeds' && dispute.verdict === 'exceeds')) {
              disputesById.set(dispute.taxonId, dispute);
            }
          }
        }
      }
    });
    const disputes = plan.targetTaxa
      .filter((taxon) => disputesById.has(taxon))
      .map((taxon) => disputesById.get(taxon)!);
    const conflictTaxa = disputes.filter((item) => item.verdict === 'exceeds').map((item) => item.taxonId);
    const uncertainTaxa = disputes.filter((item) => item.verdict === 'uncertain').map((item) => item.taxonId);
    // Journal order is authoritative. A later observation changes the decision's evidence set.
    const latest = decisions.filter((item) => item.cellId === cellId).at(-1);
    const decision = latest?.observationIds.length === entries.length &&
      latest.observationIds.every((id, index) => id === entries[index]?.id) ? latest : undefined;
    const effective = disputes.length === 0 ? entries[0]
      : entries.find((item) => item.id === decision?.chosenId);
    return { cellId, observations: entries, conflictTaxa, uncertainTaxa, disputes, effective, decision };
  });
}

export function approveDecision(
  plan: SurveyPlan, roster: readonly Observer[], cell: CellReview,
  draft: DecisionDraft, id: string, enteredAt: string,
): Decision {
  const { visit } = visitLayout(plan, draft.visitId);
  if (draft.cellId !== cell.cellId || cell.disputes.length === 0 || cell.decision) {
    throw new Error('This cell has no unresolved conflict.');
  }
  requireQualified(roster, draft.reviewerId, 'reviewer', visit.observedOn);
  if (cell.observations.some((item) => item.observerId === draft.reviewerId)) {
    throw new Error('A field observer cannot adjudicate their own cell.');
  }
  requiredById(cell.observations, draft.chosenId, 'observation in this cell');
  const reason = draft.reason.trim();
  if (reason.length < 5) throw new Error('Add a short reason for the review decision.');
  return { ...draft, id, enteredAt, reason, observationIds: cell.observations.map((item) => item.id) };
}
