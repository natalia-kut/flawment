import type { ReadyDocument } from "@/lib/flawiusz/tools/tool-list";
import { CardIcon, icons } from "./card-icon";

/** A document ready to read: the preview opens over the chat, the Documents page prints it. */
export function DocumentCard({ document: { template, project }, onPreview }: { document: ReadyDocument; onPreview: () => void }) {
  const address = `/?${new URLSearchParams({ view: "documents", template: template.id, docProject: String(project.id) })}`;
  return <section className="flawiusz-card" aria-label={`Document: ${template.name}`}>
    <header>
      <CardIcon path={icons.document} />
      <div>
        <p className="flawiusz-card-title">{template.name}</p>
        <p className="flawiusz-card-hint">{project.name} · live data</p>
      </div>
    </header>
    <footer>
      {/* In a new tab, like the other links, so the chat stays where it is. */}
      <a className="secondary-button" href={address} target="_blank" rel="noopener" title="Opens in a new tab">Open in Documents</a>
      <button type="button" className="primary-button" onClick={onPreview}>Preview</button>
    </footer>
  </section>;
}
