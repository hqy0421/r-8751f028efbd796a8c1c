import type { CampaignRollup } from '../coverage/dashboard';
import { formatCover } from '../observations/cover';
import type { RecordTrail } from './relationships';
import type { RepeatPair, RepeatQuery } from '../quality/repeats';
import type { CalibrationRow } from '../quality/calibration';

type Column = string | number | boolean | null | undefined;

export function csvCell(cell: Column): string {
  if (cell == null) return '';
  let value = String(cell);
  // Send text that spreadsheets can open without evaluating user-entered content.
  if (typeof cell === 'string' && /^[\s\uFEFF]*[=+\-@]/.test(value)) value = "'" + value;
  if (/[",\r\n]/.test(value)) return '"' + value.replaceAll('"', '""') + '"';
  return value;
}

export function encodeCsv(columns: readonly string[], rows: readonly (readonly Column[])[]): string {
  return [columns, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function campaignTable(rollup: CampaignRollup): string {
  const columns = [
    'site_id', 'site', 'visit_id', 'date', 'source', 'taxon', 'cover_percent', 'cover_lower', 'cover_upper',
    'interval_censored', 'sample_count',
    'strata_with_samples', 'planned_cells', 'unresolved_cells', 'missing_cells', 'raw_records',
  ];
  const rows = rollup.visits.flatMap((row) => row.metrics.map((metric) => [
    row.visit.quadratId, row.siteLabel, row.visit.id, row.visit.observedOn, row.sourceLabel,
    metric.taxonId, metric.percent, metric.percentLower, metric.percentUpper, metric.intervalCensored,
    row.coverage ? metric.samples : undefined,
    row.coverage ? metric.representedStrata : undefined, row.coverage?.plannedCells,
    row.coverage?.unresolvedCells.length, row.coverage?.missingCells.length,
    row.coverage ? row.rawCount : undefined,
  ]));
  return encodeCsv(columns, rows);
}

export function calibrationPairsTable(visitId: string, scope: RepeatQuery['scope'], pairs: readonly RepeatPair[]) {
  const columns = [
    'visit_id', 'scope', 'cell', 'stratum', 'taxon', 'first_observer', 'first_reading',
    'first_percent', 'first_cover', 'second_observer', 'second_reading', 'second_percent',
    'second_cover', 'minimum_gap', 'maximum_gap', 'verdict',
    'above_threshold', 'uncertain', 'first_entered_at', 'second_entered_at',
  ];
  const rows = pairs.flatMap((pair) => pair.readings.map((reading) => [
    visitId,
    scope,
    pair.cellId,
    pair.stratumId,
    reading.taxonId,
    pair.first.observerId,
    pair.first.id,
    reading.firstPercent,
    formatCover(pair.first.readings.find((row) => row.taxonId === reading.taxonId)!.value),
    pair.second.observerId,
    pair.second.id,
    reading.secondPercent,
    formatCover(pair.second.readings.find((row) => row.taxonId === reading.taxonId)!.value),
    reading.minimumGap,
    reading.maximumGap,
    reading.verdict,
    reading.exceedsThreshold,
    reading.uncertain,
    pair.first.enteredAt,
    pair.second.enteredAt,
  ]));
  return encodeCsv(columns, rows);
}

export function calibrationSummaryTable(visitId: string, scope: RepeatQuery['scope'], summary: readonly CalibrationRow[]) {
  const columns = [
    'visit_id', 'scope', 'first_observer', 'second_observer', 'taxon', 'pairs', 'cells',
    'above_threshold', 'uncertain', 'mean_absolute_difference', 'mean_second_minus_first', 'maximum_difference',
  ];
  const rows = summary.map((row) => [
    visitId,
    scope,
    row.firstObserver,
    row.secondObserver,
    row.taxonId,
    row.comparisons,
    row.cells,
    row.aboveThreshold,
    row.uncertain,
    row.meanDifference,
    row.meanSignedDifference,
    row.largestDifference,
  ]);
  return encodeCsv(columns, rows);
}

export function evidenceTable(entries: readonly RecordTrail[]): string {
  const columns = [
    'visit', 'cell', 'observation', 'observer', 'register', 'cover_scale', 'origin', 'entered_at',
    'role', 'taxon', 'code', 'cover_kind', 'cover_value', 'percent', 'lower', 'upper',
    'in_reviews', 'in_archives',
  ];
  return encodeCsv(columns, entries.flatMap(({ record, role, citedBy, archivedIn }) => (
    record.readings.map((reading) => [
      record.visitId, record.cellId, record.id, record.observerId, record.taxonomyId, record.scaleId,
      record.originId, record.enteredAt, role, reading.taxonId, reading.code,
      reading.value.kind,
      formatCover(reading.value),
      reading.value.kind === 'percent' ? reading.value.percent : null,
      reading.value.kind === 'class' ? reading.value.lower : reading.value.percent,
      reading.value.kind === 'class' ? reading.value.upper : reading.value.percent,
      citedBy.map((entry) => entry.id).join(' '), archivedIn.map((entry) => entry.id).join(' '),
    ])
  )));
}
