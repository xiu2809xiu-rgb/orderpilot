// A promptfoo assertion of the accuracy harness. It only reads what the
// provider already scored with AccuracyScorer: a document passes when every
// field and every line is right. The figure that gates a run is not this one;
// apps/api/eval/accuracy-report.ts computes it from the same outputs.
export default function assertDocument(output) {
  const body = JSON.parse(output);
  const fields = body.score.fields;
  const byKind = {};
  for (const f of fields) {
    byKind[f.kind] ??= [0, 0];
    byKind[f.kind][1] += 1;
    if (f.verdict === "correct") byKind[f.kind][0] += 1;
  }
  const right = fields.filter((f) => f.verdict === "correct").length;
  return {
    pass: body.score.documentCorrect === true,
    score: fields.length === 0 ? 0 : right / fields.length,
    reason: `${String(right)} of ${String(fields.length)} fields right`,
    namedScores: Object.fromEntries(
      Object.entries(byKind).map(([k, [ok, n]]) => [k, ok / n]),
    ),
  };
}
