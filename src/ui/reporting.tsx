import { useState } from 'react';
import { Share, Text, View } from 'react-native';
import type { Coverage } from '../coverage/summary';
import type { Snapshot, SurveyJournal } from '../journal/survey';
import { Action, Panel, Picker } from './controls';
import { ui } from './theme';

function percent(value: number | null) {
  return value == null ? 'No estimate' : `${value.toFixed(1)}%`;
}

function estimateText(lower: number | null, upper: number | null, point: number | null, censored: boolean) {
  if (lower == null || upper == null) return 'No estimate';
  if (!censored || point != null) return percent(point ?? lower);
  return `${lower.toFixed(1)}–${upper.toFixed(1)}% (class interval)`;
}

function CoverageView({ coverage }: { coverage: Coverage }) {
  return <>
    <Text style={ui.bold}>{coverage.effectiveCells} of {coverage.plannedCells} planned cells effective</Text>
    <Text style={ui.text}>Missing · {coverage.missingCells.join(', ') || 'none'}</Text>
    <Text style={ui.text}>Unresolved · {coverage.unresolvedCells.join(', ') || 'none'}</Text>
    {coverage.species.map((species) => <View key={species.taxonId} style={ui.separator}>
      <Text style={ui.bold}>{species.taxonId} · {estimateText(species.percentLower, species.percentUpper, species.percent, species.intervalCensored)}</Text>
      {species.strata.map((layer) => <Text key={layer.stratumId} style={ui.text}>
        {layer.stratumId} · {layer.samples.length} cells · {layer.mean == null
          ? (layer.meanLower == null ? 'No estimate' : `${layer.meanLower.toFixed(1)}–${layer.meanUpper!.toFixed(1)}%`)
          : `${layer.mean.toFixed(1)}%`} · weight {layer.weight}
      </Text>)}
    </View>)}
  </>;
}

export function ReportingScreen({ visitId, journal, state, busy, onSave, onError }: {
  visitId: string; journal: SurveyJournal; state: Snapshot; busy: boolean;
  onSave: () => void; onError: (message: string) => void;
}) {
  const [archiveId, setArchive] = useState<string>();
  const archives = state.archives.filter((item) => item.coverage.visitId === visitId);
  const selected = archives.find((item) => item.id === archiveId);
  const coverage = journal.coverage(state, visitId);
  const hasReadings = state.observations.some((entry) => entry.visitId === visitId);

  async function share() {
    if (!selected) return;
    try {
      await Share.share({ message: JSON.stringify(selected, null, 2) });
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Unable to open the share sheet.');
    }
  }

  return <>
    <Text style={ui.title}>Coverage and evidence</Text>
    <Panel>
      <Text style={ui.subtitle}>Current visit estimate</Text>
      <CoverageView coverage={coverage} />
      <Action label="Archive this visit" disabled={busy || !hasReadings} onPress={onSave} />
    </Panel>
    <Panel>
      <Text style={ui.subtitle}>Saved evidence</Text>
      {archives.length === 0 ? <Text style={ui.text}>No archives for this visit yet.</Text>
        : <Picker label="Open archive" choices={archives.map((item) => ({ id: item.id, label: item.id }))}
          value={archiveId} onChange={setArchive} />}
      {selected && <>
        <Text style={ui.text}>{selected.createdAt} · through revision {selected.throughRevision}</Text>
        <Text style={ui.text}>{selected.origin.id} · {selected.observations.length} raw readings · {selected.decisions.length} decisions</Text>
        <CoverageView coverage={selected.coverage} />
        <Action label="Share evidence JSON" onPress={() => { void share(); }} />
      </>}
    </Panel>
  </>;
}
