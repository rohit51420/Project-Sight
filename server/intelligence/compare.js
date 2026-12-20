export function compareDocuments(baseDoc, targetDoc) {
  const baseFields = baseDoc.analysis?.fields ?? {};
  const targetFields = targetDoc.analysis?.fields ?? {};
  const allKeys = [...new Set([...Object.keys(baseFields), ...Object.keys(targetFields)])];

  const changedFields = [];
  for (const key of allKeys) {
    const bv = baseFields[key]?.value ?? baseDoc.analysis?.summary?.[key] ?? null;
    const tv = targetFields[key]?.value ?? targetDoc.analysis?.summary?.[key] ?? null;
    if ((bv || '') !== (tv || '')) {
      changedFields.push({
        field: key,
        baseValue: bv,
        targetValue: tv,
        kind: !bv ? 'added' : !tv ? 'removed' : 'modified',
        baseEvidence: baseFields[key]?.evidence ?? null,
        targetEvidence: targetFields[key]?.evidence ?? null
      });
    }
  }

  const baseReqs = baseDoc.analysis?.requirements ?? {};
  const targetReqs = targetDoc.analysis?.requirements ?? {};
  const categories = [...new Set([...Object.keys(baseReqs), ...Object.keys(targetReqs)])];
  const requirementChanges = {};

  for (const cat of categories) {
    const bList = new Set((baseReqs[cat] ?? []).map(s => s.trim()));
    const tList = new Set((targetReqs[cat] ?? []).map(s => s.trim()));
    const added = [...tList].filter(x => !bList.has(x));
    const removed = [...bList].filter(x => !tList.has(x));
    if (added.length || removed.length) {
      requirementChanges[cat] = { added, removed };
    }
  }

  const basePenalties = new Set((baseDoc.analysis?.penaltyClauses ?? []).map(p => p.clause));
  const targetPenalties = new Set((targetDoc.analysis?.penaltyClauses ?? []).map(p => p.clause));
  const newPenaltyClauses = [...targetPenalties].filter(c => !basePenalties.has(c));
  const removedPenaltyClauses = [...basePenalties].filter(c => !targetPenalties.has(c));

  return {
    baseDocument: { id: baseDoc.id, name: baseDoc.name, analyzedAt: baseDoc.analysis?.analyzedAt ?? null, classification: baseDoc.analysis?.classification?.category ?? 'Unknown' },
    targetDocument: { id: targetDoc.id, name: targetDoc.name, analyzedAt: targetDoc.analysis?.analyzedAt ?? null, classification: targetDoc.analysis?.classification?.category ?? 'Unknown' },
    changedFields,
    requirementChanges,
    newPenaltyClauses,
    removedPenaltyClauses,
    summary:
      changedFields.length === 0 && Object.keys(requirementChanges).length === 0 && !newPenaltyClauses.length && !removedPenaltyClauses.length
        ? 'No structured field or clause differences detected between these two documents.'
        : `${changedFields.length} field change(s), ${Object.keys(requirementChanges).length} requirement category diff(s), and ${newPenaltyClauses.length} new penalty clause(s) detected.`
  };
}
