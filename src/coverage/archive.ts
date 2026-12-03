import { requiredById, visitLayout, type SurveyPlan } from '../design/plan';
import type { Origin } from '../marking/origin';
import type { Observation } from '../observations/readings';
import type { CoverScale } from '../observations/scales';
import type { Decision } from '../review/decisions';
import type { Observer, Taxonomy } from '../taxonomy/register';
import { calculateCoverage, type Coverage } from './summary';

export type Archive = {
  format: 'quadratfield/2';
  id: string;
  createdAt: string;
  throughRevision: number;
  plan: SurveyPlan;
  origin: Origin;
  observations: readonly Observation[];
  decisions: readonly Decision[];
  registers: readonly Taxonomy[];
  // Every scale referenced by a class reading is frozen alongside the evidence,
  // so an old report keeps the class bands in force when the readings were taken.
  scales: readonly CoverScale[];
  roster: readonly Observer[];
  coverage: Coverage;
};

export function assembleArchive(
  plan: SurveyPlan, origins: readonly Origin[], observations: readonly Observation[],
  decisions: readonly Decision[], registers: readonly Taxonomy[], scales: readonly CoverScale[],
  roster: readonly Observer[],
  visitId: string, throughRevision: number, createdAt: string, id: string,
): Archive {
  const { visit, quadrat } = visitLayout(plan, visitId);
  const origin = origins.find((candidate) => candidate.quadratId === quadrat.id);
  if (!origin) throw new Error('Mark the quadrat before archiving a visit.');
  const visitObservations = observations.filter((item) => item.visitId === visitId);
  if (visitObservations.length === 0) throw new Error('Record a reading before archiving this visit.');
  const visitDecisions = decisions.filter((item) => item.visitId === visitId);
  const registerIds = new Set(visitObservations.map((item) => item.taxonomyId));
  const scaleIds = new Set(visitObservations.map((item) => item.scaleId));
  const members = new Set([...visitObservations.map((item) => item.observerId), ...visitDecisions.map((item) => item.reviewerId)]);
  return {
    format: 'quadratfield/2', id, createdAt, throughRevision,
    plan: { ...plan, quadrats: [quadrat], visits: [visit] }, origin, observations: visitObservations,
    decisions: visitDecisions,
    registers: [...registerIds].map((key) => requiredById(registers, key, 'register')),
    scales: [...scaleIds].map((key) => requiredById(scales, key, 'cover-class standard')),
    roster: [...members].map((key) => requiredById(roster, key, 'team member')),
    coverage: calculateCoverage(plan, visitId, visitObservations, visitDecisions),
  };
}
