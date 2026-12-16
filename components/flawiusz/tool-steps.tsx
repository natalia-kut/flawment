type Step = { name: string; label?: string; ok: boolean };

/** What Flawiusz looked up or changed: a live list while he works, folded away under the answer. */
export function ToolSteps({ steps, working }: { steps: Step[]; working: boolean }) {
  // The same step several times in a row (looking people up one by one) is one line with a count.
  const rows: (Step & { times: number })[] = [];
  for (const step of steps) {
    const last = rows.at(-1);
    if (last && last.name === step.name && last.ok === step.ok) last.times++;
    else rows.push({ ...step, times: 1 });
  }
  const list = <ol>{rows.map(({ name, label, ok, times }, index) => (
    <li key={index} data-ok={ok}>
      <span className="flawiusz-step-mark" aria-hidden="true">{ok ? "✓" : "!"}</span>
      <span>{label ?? name}{times > 1 && <b> ×{times}</b>}</span>
      {!working && <code>{name}</code>}
      {!ok && <em>did not work</em>}
    </li>
  ))}</ol>;
  if (working) return <div className="flawiusz-tool-activity">{list}</div>;
  return <details className="flawiusz-tool-activity">
    <summary>Tool activity ({steps.length})</summary>
    {list}
  </details>;
}
