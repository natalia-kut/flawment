/** The line icon in the corner of a chat card. */
export function CardIcon({ path }: { path: string }) {
  return <span className="flawiusz-card-icon" aria-hidden="true">
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>
  </span>;
}

export const icons = {
  check: "M5 12.5l4.5 4.5L19 7.5",
  bin: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6",
  personOff: "M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM3.5 20c.5-3.6 3-5.5 6.5-5.5 1.4 0 2.6.3 3.6.9M16 18h5",
  document: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6",
  project: "M3.5 6.5h6l2 2.5h9v10h-17z",
};
