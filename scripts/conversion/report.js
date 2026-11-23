/**
 * The dry-run report (written beside the backup, outside the repo).
 */
const line = (x) => `- ${x}`;
const json = (x) => "`" + JSON.stringify(x) + "`";

export function renderReport(result, { backupDir, decisionsPath, undecided }) {
  const out = [];
  out.push("# Song identity conversion — dry run", "");
  out.push(`Backup: ${backupDir}`, `Decisions file: ${decisionsPath}`, "");

  out.push("## Verify (step 8)", "");
  out.push(
    result.failures.length
      ? result.failures.map(line).join("\n")
      : "Pass: no failures outside undecided keeper items.",
    "",
  );
  if (result.pendingFailures.length)
    out.push(
      `${result.pendingFailures.length} checks wait on undecided keeper items:`,
      ...result.pendingFailures.map(line),
      "",
    );

  out.push("## Counts", "");
  for (const [k, v] of Object.entries(result.counts))
    out.push(line(`${k}: ${v}`));
  out.push("");

  const byKind = {};
  for (const i of result.keeperList) byKind[i.kind] = (byKind[i.kind] || 0) + 1;
  out.push(
    `## Keeper list (${result.keeperList.length} items, ${undecided.length} undecided)`,
    "",
    Object.entries(byKind)
      .map(([k, n]) => line(`${k}: ${n}`))
      .join("\n"),
    "",
    'Write each answer into the decisions file as `"<id>": { "choice": "<option>", ... }`.',
    "",
  );
  if (result.invalidDecisions.length)
    out.push(
      "Decisions present but not valid (wrong choice or a missing field):",
      ...result.invalidDecisions.map(line),
      "",
    );
  const open = new Set(undecided.map((i) => i.id));
  for (const i of result.keeperList) {
    out.push(`### ${open.has(i.id) ? "OPEN" : "decided"} — ${i.kind}`);
    out.push(line(`id: ${json(i.id)}`));
    out.push(line(i.summary));
    out.push(line(`options: ${i.options.join(", ")}`));
    if (i.fields) out.push(line(`fields needed: ${json(i.fields)}`));
    out.push(line(`proposal: ${json(i.proposal)}`), "");
  }

  out.push(`## Title changes (${result.titleChanges.length})`, "");
  for (const c of result.titleChanges)
    out.push(line(`${c.from} → ${c.to} (${c.reason}; ${c.songId})`));
  out.push("");

  out.push(
    `## Picks and history linked to a song with a different title (${result.resolvedTitles.length})`,
    "",
  );
  for (const c of result.resolvedTitles)
    out.push(line(`${c.where}: ${c.from} → ${c.to}`));
  out.push("");

  out.push(
    `## Lines whose shown song changes (${result.lineChanges.length})`,
    "",
  );
  for (const c of result.lineChanges)
    out.push(line(`${c.date} line ${c.line}: ${c.before} → ${c.after}`));
  out.push("");

  out.push(
    `## Same-date duplicate uses dropped (${result.duplicateUses.length})`,
    "",
  );
  for (const d of result.duplicateUses) out.push(line(`${d.date} ${d.title}`));
  out.push("");

  out.push(
    `## Title-cleanup examples (${result.cleanupExamples.length}, not applied)`,
    "",
  );
  for (const c of result.cleanupExamples) out.push(line(`${c.from} → ${c.to}`));
  out.push("");
  return out.join("\n");
}
