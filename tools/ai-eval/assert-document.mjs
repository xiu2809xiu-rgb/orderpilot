// A promptfoo assertion of the accuracy harness. It only reads what the
// provider already scored with AccuracyScorer: a document passes when every
// field and every line is right. The figure that gates a run is not this one;
// apps/api/eval/accuracy-report.ts computes it from the same outputs.
//
// A case whose output says kind "typed-fields" is the field figure of a PI, an invoice or a
// packing list: it passes when every field and line is right, and it is not the verdict either.
//
// A case whose output says kind "type" is a document-type case: it passes when
// the type read is the true type. That is promptfoo's own flag and it is not the
// verdict either: the type gate of apps/api/eval/type-gate.ts is, and it also
// fails a wrong type given at 0.9 confidence or more.
export default function assertDocument(output) {
  const body = JSON.parse(output);
  if (body.kind === "type") {
    const right = body.given.type === body.expected;
    return {
      pass: right,
      score: right ? 1 : 0,
      reason: `type ${String(body.expected)} read as ${String(body.given.type)} at ${String(body.given.confidence)}`,
    };
  }
  if (body.kind === "typed-fields") {
    // promptfoo's flag again, not the verdict: the three typed gates are.
    const all = body.score.fields;
    const ok = all.filter((f) => f.verdict === "correct").length;
    return {
      pass: body.score.documentCorrect === true,
      score: all.length === 0 ? 0 : ok / all.length,
      reason: `${String(ok)} of ${String(all.length)} fields right`,
    };
  }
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
