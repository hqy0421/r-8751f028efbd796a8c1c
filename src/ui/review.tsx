import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { formatCover, gapLabel, coverGap } from '../observations/cover';
import type { Snapshot, SurveyJournal } from '../journal/survey';
import type { CellReview, DecisionDraft } from '../review/decisions';
import { Action, Panel, Picker } from './controls';
import { ui } from './theme';

function DecisionForm({ cell, visitId, journal, busy, onSave }: {
  cell: CellReview; visitId: string; journal: SurveyJournal; busy: boolean;
  onSave: (draft: DecisionDraft) => void;
}) {
  const reviewers = journal.roster.filter((person) => person.role === 'reviewer');
  const [reviewerId, setReviewer] = useState(reviewers[0]?.id ?? '');
  const [chosenId, setChosen] = useState('');
  const [reason, setReason] = useState('');
  return <>
    <Picker label="Independent reviewer" choices={reviewers.map((person) => ({ id: person.id, label: person.name }))}
      value={reviewerId} onChange={setReviewer} />
    <Picker label="Use observation" choices={cell.observations.map((entry) => ({ id: entry.id, label: entry.id }))}
      value={chosenId} onChange={setChosen} />
    <Text style={ui.label}>Reason for selecting this observation</Text>
    <TextInput accessibilityLabel="Review reason" style={ui.input} value={reason} onChangeText={setReason} />
    <Action label="Resolve cell conflict" disabled={busy || !chosenId || !reviewerId || reason.trim().length < 5}
      onPress={() => onSave({ visitId, cellId: cell.cellId, reviewerId, chosenId, reason })} />
  </>;
}

function DisputeSummary({ cell, plan }: { cell: CellReview; plan: SurveyJournal['plan'] }) {
  if (cell.disputes.length === 0) return null;
  const uncertain = cell.disputes.filter((item) => item.verdict === 'uncertain');
  const definite = cell.disputes.filter((item) => item.verdict === 'exceeds');
  return <>
    {definite.length > 0 && <Text style={ui.notice}>
      Disagreement beyond {plan.conflictPoints} points · {definite.map((item) => item.taxonId).join(', ')}
    </Text>}
    {uncertain.length > 0 && <Text style={ui.notice}>
      Evidence inconclusive · {uncertain.map((item) => item.taxonId).join(', ')} — a class band straddles the
      {' '}{plan.conflictPoints}-point threshold, so the bench cannot settle this from a midpoint.
    </Text>}
  </>;
}

function PairGaps({ cell, plan }: { cell: CellReview; plan: SurveyJournal['plan'] }) {
  if (cell.observations.length < 2) return null;
  const taxa = cell.disputes.map((item) => item.taxonId);
  const rows = taxa.flatMap((taxon) => {
    const present = cell.observations
      .map((entry) => ({ entry, reading: entry.readings.find((item) => item.taxonId === taxon) }))
      .filter((row): row is { entry: NonNullable<typeof row.entry>; reading: NonNullable<typeof row.reading> } => !!row.reading);
    const gaps: { taxon: string; text: string }[] = [];
    for (let index = 0; index < present.length; index++) {
      for (let right = index + 1; right < present.length; right++) {
        const a = present[index]!;
        const b = present[right]!;
        if (a.entry.observerId === b.entry.observerId) continue;
        gaps.push({
          taxon,
          text: `${a.entry.id} vs ${b.entry.id}: gap ${gapLabel(coverGap(a.reading.value, b.reading.value))} points · threshold ${plan.conflictPoints}`,
        });
      }
    }
    return gaps;
  });
  return <>{rows.map((row) => <Text key={`${row.taxon}-${row.text}`} style={ui.text}>{row.taxon} · {row.text}</Text>)}</>;
}

export function ReviewScreen({ visitId, journal, state, busy, onSave }: {
  visitId: string; journal: SurveyJournal; state: Snapshot; busy: boolean;
  onSave: (draft: DecisionDraft) => void;
}) {
  return <>
    <Text style={ui.title}>Review field readings</Text>
    {journal.review(state, visitId).map((cell) => <Panel key={cell.cellId}>
      <Text style={ui.subtitle}>{cell.cellId} · {cell.observations.length} observations</Text>
      <DisputeSummary cell={cell} plan={journal.plan} />
      {cell.observations.length === 0 && <Text style={ui.text}>Awaiting first reading</Text>}
      <PairGaps cell={cell} plan={journal.plan} />
      {cell.observations.map((entry) => <View style={ui.separator} key={entry.id}>
        <Text style={ui.bold}>{entry.id} · {entry.observerId} · {entry.taxonomyId} · {entry.scaleId}
          {entry.id === cell.effective?.id ? ' · Counts in coverage' : ''}</Text>
        <Text style={ui.text}>{entry.readings.map((item) => `${item.code} ${formatCover(item.value)}`).join(' · ')}</Text>
      </View>)}
      {cell.decision && <Text style={ui.text}>Reviewed by {cell.decision.reviewerId} · {cell.decision.reason}</Text>}
      {cell.disputes.length > 0 && !cell.decision && <DecisionForm
        key={cell.observations.map((entry) => entry.id).join(',')} cell={cell}
        visitId={visitId} journal={journal} busy={busy} onSave={onSave} />}
    </Panel>)}
  </>;
}
