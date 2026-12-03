import { useMemo, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import type { Cell, Visit } from '../design/plan';
import type { Snapshot, SurveyJournal } from '../journal/survey';
import { formatCover } from '../observations/cover';
import { scaleInForce } from '../observations/scales';
import type { ObservationDraft } from '../observations/readings';
import { Action, Panel, Picker } from './controls';
import { ui } from './theme';

type EntryMode = 'percent' | 'class';

export function SamplingScreen({ visit, cells, state, journal, busy, onSave, initialCell }: {
  visit: Visit; cells: readonly Cell[]; state: Snapshot; journal: SurveyJournal;
  busy: boolean; onSave: (draft: ObservationDraft) => Promise<boolean>;
  initialCell?: string;
}) {
  const [cellId, setCell] = useState(cells.find((cell) => cell.id === initialCell)?.id ?? cells[0]?.id ?? '');
  const observers = journal.roster.filter((person) => person.role === 'observer');
  const [observerId, setObserver] = useState(observers[0]?.id ?? '');
  const [taxonomyId, setTaxonomy] = useState(journal.registers[0]?.id ?? '');
  // The scale in force on the visit date is the quick-walkthrough default. Older
  // standards remain selectable so legacy visits can be replayed against theirs.
  const inForce = useMemo(() => scaleInForce(journal.scales, visit.observedOn), [journal.scales, visit.observedOn]);
  const [scaleId, setScaleId] = useState(inForce.id);
  const [mode, setMode] = useState<EntryMode>('percent');
  const [fields, setFields] = useState<Record<string, string>>({});
  const registry = journal.registers.find((item) => item.id === taxonomyId);
  const scale = journal.scales.find((item) => item.id === scaleId) ?? inForce;
  const entries = state.observations.filter((item) => item.visitId === visit.id && item.cellId === cellId);
  const marked = state.origins.some((item) => item.quadratId === visit.quadratId);

  function reset(nextMode?: EntryMode) {
    setFields({});
    if (nextMode) setMode(nextMode);
  }

  async function save() {
    if (await onSave({ visitId: visit.id, cellId, observerId, taxonomyId, scaleId: scale.id, fields })) {
      setFields({});
    }
  }

  return <>
    <Text style={ui.title}>Stratified readings</Text>
    <Panel>
      {!marked && <Text style={ui.notice}>Mark this quadrat on the Origin tab first.</Text>}
      <Picker label="Sample cell" choices={cells.map((cell) => ({ id: cell.id, label: `${cell.id} · ${cell.stratumId}` }))}
        value={cellId} onChange={(id) => { setCell(id); reset(); }} />
      <Picker label="Observer" choices={observers.map((person) => ({ id: person.id, label: person.name }))}
        value={observerId} onChange={(id) => { setObserver(id); reset(); }} />
      <Picker label="Taxonomic register" choices={journal.registers} value={taxonomyId}
        onChange={(id) => { setTaxonomy(id); reset(); }} />
      <Picker label="Entry mode"
        choices={[{ id: 'percent', label: 'Percent re-read' }, { id: 'class', label: 'Quick class walkthrough' }]}
        value={mode} onChange={(id) => reset(id as EntryMode)} />
      <Picker label="Cover-class standard"
        choices={journal.scales.map((item) => ({
          id: item.id,
          label: item.validFrom <= visit.observedOn
            ? `${item.label} (from ${item.validFrom})`
            : `${item.label} (not yet in force)`,
        }))}
        value={scale.id} onChange={(id) => { setScaleId(id); reset(); }} />
      {scale.validFrom > visit.observedOn &&
        <Text style={ui.notice}>{scale.label} takes effect {scale.validFrom}, after this visit.</Text>}
      <Text style={ui.text}>
        {mode === 'class'
          ? `Quick walkthrough: pick one band per species. Bands are stored as intervals under ${scale.label}; no midpoint is ever substituted.`
          : 'Enter 0 for a confirmed absence. Species can overlap, so their totals can exceed 100%.'}
      </Text>
      {registry?.taxa.map((taxon) => <View key={taxon.code} style={ui.stack}>
        <Text style={ui.label}>{taxon.label} · {taxon.code}{mode === 'percent' ? ' (%)' : ` · ${scale.id}`}</Text>
        {mode === 'percent'
          ? <TextInput accessibilityLabel={`${taxon.label} percentage`} style={ui.input}
            keyboardType="decimal-pad" editable={!busy} value={fields[taxon.code] ?? ''}
            onChangeText={(value) => setFields((old) => ({ ...old, [taxon.code]: value }))} />
          : <Picker label={`${taxon.code} class`}
            choices={scale.classes.map((band) => ({ id: band.id, label: `${band.id} ${band.lower}–${band.upper}%` }))}
            value={fields[taxon.code] ?? ''}
            onChange={(value) => setFields((old) => ({ ...old, [taxon.code]: value }))} />}
      </View>)}
      <Action label="Save independent observation"
        disabled={busy || !marked || !registry || !observerId || !cellId || Object.keys(fields).length === 0}
        onPress={() => { void save(); }} />
    </Panel>
    <Panel>
      <Text style={ui.subtitle}>{cellId} · {entries.length} saved observations</Text>
      {entries.map((entry) => <View key={entry.id} style={ui.separator}>
        <Text style={ui.bold}>{entry.id} · {entry.observerId} · {entry.taxonomyId} · {entry.scaleId}</Text>
        <Text style={ui.text}>{entry.readings.map((item) => `${item.code} ${formatCover(item.value)}`).join(' · ')}</Text>
      </View>)}
    </Panel>
  </>;
}
