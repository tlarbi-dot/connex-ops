// The colour icons of the app: a white symbol on a glossy tile. Drawn for CONNEX on a 24 px grid (see DESIGN.md, section 6).
// `cut` parts show the colour of the tile, `soft` parts are see-through white.
const soft = 'fill-opacity=".58"', cut = 'fill="var(--g2)"';
const line = (d: string, w = 1.9) => `<path d="${d}" fill="none" stroke="var(--g2)" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;

const HUE = {
  blue: ['#5b9bff', '#1f5be0'], indigo: ['#8a8bff', '#4a3fd6'], violet: ['#b47dff', '#7430d8'], sky: ['#43c6f2', '#0a7fc0'],
  pink: ['#ff83b8', '#d12c7b'], orange: ['#ff9a5e', '#dc5418'], amber: ['#ffc55c', '#d98500'], slate: ['#93a7c6', '#4f6385'],
} as const;

const GLYPHS = {
  dash: ['blue', `<rect x="3" y="3" width="8" height="10" rx="2.2"/><rect x="13" y="3" width="8" height="6" rx="2" ${soft}/><rect x="13" y="11" width="8" height="10" rx="2.2"/><rect x="3" y="15" width="8" height="6" rx="2" ${soft}/>`],
  fin: ['violet', `<rect x="4.5" y="3.5" width="17" height="11" rx="2.6" ${soft}/><rect x="1.8" y="7.5" width="17.6" height="12.5" rx="2.8"/><circle cx="10.6" cy="13.75" r="3" ${cut}/><path d="M4.6 13.75h.01M16.6 13.75h.01" stroke="var(--g2)" stroke-width="2" stroke-linecap="round"/>`],
  perf: ['sky', `<rect x="3" y="13" width="5" height="8" rx="1.7" ${soft}/><rect x="9.5" y="8.5" width="5" height="12.5" rx="1.7" fill-opacity=".8"/><rect x="16" y="3" width="5" height="18" rx="1.7"/>`],
  board: ['indigo', `<rect x="2.6" y="3" width="5.6" height="18" rx="1.8"/><rect x="9.2" y="3" width="5.6" height="12" rx="1.8" ${soft}/><rect x="15.8" y="3" width="5.6" height="15" rx="1.8"/>${line('M4.6 6.8h1.6M4.6 10.2h1.6M17.8 6.8h1.6M17.8 10.2h1.6', 1.7)}`],
  upload: ['orange', `<path d="M4.5 9V5.2A2.2 2.2 0 0 1 6.7 3h10.6a2.2 2.2 0 0 1 2.2 2.2V9z" ${soft}/><path d="M2 8.8A2.8 2.8 0 0 1 4.8 6h3.4c.7 0 1.3.3 1.8.8l1 1.1h8.2A2.8 2.8 0 0 1 22 10.7v7.5A2.8 2.8 0 0 1 19.2 21H4.8A2.8 2.8 0 0 1 2 18.2z"/>${line('M12 17.6v-5.8M9.3 14l2.7-2.6 2.7 2.6')}`],
  truck: ['blue', `<rect x="1.5" y="5" width="12.3" height="11.5" rx="2.2"/><path d="M15 8.5h2.9c.7 0 1.3.3 1.7.9l2.5 3.6c.3.4.4.8.4 1.2v.8a2 2 0 0 1-2 2H15z" ${soft}/><circle cx="6.7" cy="17.5" r="3" stroke="var(--g2)" stroke-width="1.5"/><circle cx="17.4" cy="17.5" r="3" stroke="var(--g2)" stroke-width="1.5"/><circle cx="6.7" cy="17.5" r=".9" ${cut}/><circle cx="17.4" cy="17.5" r=".9" ${cut}/>`],
  ship: ['sky', `<path d="M11.1 2.3a2 2 0 0 1 1.8 0l7.7 4a.6.6 0 0 1 0 1.1l-7.7 4a2 2 0 0 1-1.8 0l-7.7-4a.6.6 0 0 1 0-1.1z"/><path d="M2.5 9.3c0-.4.4-.6.8-.4l7.3 3.8c.3.2.5.5.5.8v7.8c0 .4-.4.6-.8.4l-6.7-3.5a2 2 0 0 1-1.1-1.8z" fill-opacity=".82"/><path d="M21.5 9.3c0-.4-.4-.6-.8-.4l-7.3 3.8a.9.9 0 0 0-.5.8v7.8c0 .4.4.6.8.4l6.7-3.5a2 2 0 0 0 1.1-1.8z" ${soft}/>`],
  tasks: ['indigo', `<rect x="4" y="3.8" width="16" height="17.7" rx="3"/><rect x="8" y="1.8" width="8" height="4.8" rx="1.8" stroke="var(--g2)" stroke-width="1.4"/>${line('m8.2 13.6 2.7 2.7 5-5.4', 2.2)}`],
  pay: ['violet', `<rect x="2" y="4.5" width="20" height="15" rx="3"/><rect x="2" y="8" width="20" height="3.2" ${cut} fill-opacity=".85"/><rect x="5" y="14.5" width="5.5" height="2" rx="1" ${cut}/><circle cx="17.5" cy="15.5" r="1.5" ${cut} fill-opacity=".6"/>`],
  cash: ['pink', `<circle cx="16.5" cy="7.5" r="5.5" ${soft}/><circle cx="9" cy="14.5" r="7.3" stroke="var(--g2)" stroke-width="1.2"/><path d="M11.5 12.4a3.2 3.2 0 1 0 0 4.2M9.3 10v9" fill="none" stroke="var(--g2)" stroke-width="1.7" stroke-linecap="round"/>`],
  alert: ['amber', `<path d="M9.9 3.6a2.4 2.4 0 0 1 4.2 0l7.7 13.7a2.4 2.4 0 0 1-2.1 3.6H4.3a2.4 2.4 0 0 1-2.1-3.6z"/><path d="M12 9v4.6M12 17.3h.01" fill="none" stroke="#8a4b00" stroke-width="2.3" stroke-linecap="round"/>`],
  waybill: ['orange', `<path d="M5.8 2h8.4L20 7.8v5.4H3V4.8A2.8 2.8 0 0 1 5.8 2z" ${soft}/>${line('M6.6 6h5M6.6 9.4h8.6', 1.7)}<rect x="1.6" y="12" width="11.6" height="7.4" rx="1.8"/><path d="M14.4 13.8h3.1c.6 0 1.1.3 1.5.8l2.2 2.8c.2.3.3.6.3 1v1H14.4z"/><circle cx="6" cy="19.6" r="2.3" stroke="var(--g2)" stroke-width="1.4"/><circle cx="17.4" cy="19.6" r="2.3" stroke="var(--g2)" stroke-width="1.4"/>`],
  warehouse: ['blue', `<path d="M1.8 8.3 11 3a2 2 0 0 1 2 0l9.2 5.3a1 1 0 0 1 .5.9V11H1.3V9.2a1 1 0 0 1 .5-.9z"/><path d="M3.3 12h17.4v8a1.5 1.5 0 0 1-1.5 1.5H4.8A1.5 1.5 0 0 1 3.3 20z" ${soft}/><rect x="7.3" y="14" width="9.4" height="7.5" rx="1"/>${line('M9.2 16.5h5.6M9.2 19h5.6', 1.3)}`],
  clients: ['pink', `<rect x="12" y="8" width="9" height="13.5" rx="2" ${soft}/><rect x="3" y="2.5" width="11.5" height="19" rx="2.2"/>${line('M6.7 6.8h.01M10.8 6.8h.01M6.7 10.7h.01M10.8 10.7h.01M6.7 14.6h.01M10.8 14.6h.01', 2.1)}`],
  report: ['sky', `<path d="M6.5 2h6.7l6.8 6.8v10.4a2.8 2.8 0 0 1-2.8 2.8H6.5a2.8 2.8 0 0 1-2.8-2.8V4.8A2.8 2.8 0 0 1 6.5 2z"/><path d="M13.2 2 20 8.8h-4.8a2 2 0 0 1-2-2z" ${cut} fill-opacity=".45"/>${line('M7.7 12.5h8.3M7.7 16.5h5.3', 1.8)}`],
  month: ['orange', `<rect x="3" y="4.5" width="18" height="17" rx="3"/>${line('M8 2.5v4M16 2.5v4M3 9.5h18', 1.6)}<rect x="6.8" y="14.5" width="2.6" height="4" rx=".8" fill="var(--g2)"/><rect x="10.7" y="12.5" width="2.6" height="6" rx=".8" fill="var(--g2)"/><rect x="14.6" y="11.5" width="2.6" height="7" rx=".8" fill="var(--g2)"/>`],
  importer: ['indigo', `<rect x="2.5" y="3" width="17" height="16.5" rx="2.8"/>${line('M2.5 8.3h17M8.3 8.3v11M2.5 13.7h17', 1.3)}<circle cx="17.3" cy="16.8" r="5.2" stroke="var(--g2)" stroke-width="1.5"/>${line('M17.3 14.2v4.8m-2-1.9 2 2 2-2', 1.6)}`],
  settings: ['slate', `<rect x="2.5" y="5" width="19" height="2.4" rx="1.2" ${soft}/><rect x="2.5" y="11" width="19" height="2.4" rx="1.2" ${soft}/><rect x="2.5" y="17" width="19" height="2.4" rx="1.2" ${soft}/><circle cx="15.5" cy="6.2" r="3"/><circle cx="8" cy="12.2" r="3"/><circle cx="16.5" cy="18.2" r="3"/>`],
  users: ['violet', `<circle cx="16.8" cy="8.5" r="3.2" ${soft}/><path d="M16.3 13.2c3.5 0 5.9 2.4 5.9 5.7 0 .8-.6 1.3-1.3 1.3h-3.2z" ${soft}/><circle cx="8.8" cy="7.6" r="4.1"/><path d="M1.8 19.7a7 7 0 0 1 14 0c0 .8-.6 1.4-1.4 1.4H3.2c-.8 0-1.4-.6-1.4-1.4z"/>`],
  camera: ['pink', `<path d="M8.8 4h6.4c.6 0 1.1.3 1.5.8L18 6.5h1.2A2.8 2.8 0 0 1 22 9.3v8.4a2.8 2.8 0 0 1-2.8 2.8H4.8A2.8 2.8 0 0 1 2 17.7V9.3a2.8 2.8 0 0 1 2.8-2.8H6l1.3-1.7c.4-.5.9-.8 1.5-.8z"/><circle cx="12" cy="13" r="4.3" ${cut}/><circle cx="12" cy="13" r="2.1"/>`],
  note: ['sky', `<path d="M5 3h14a3 3 0 0 1 3 3v8.5a3 3 0 0 1-3 3h-7.5L7 21.3a.8.8 0 0 1-1.3-.6v-3.2H5a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z"/>${line('M7 8.3h10M7 12.3h6', 1.9)}`],
  vessel: ['blue', `<rect x="6" y="4.5" width="5.3" height="4.2" rx="1" ${soft}/><rect x="12.7" y="4.5" width="5.3" height="4.2" rx="1"/><rect x="3.5" y="9.8" width="5" height="3.7" rx="1"/><rect x="9.5" y="9.8" width="5" height="3.7" rx="1" ${soft}/><rect x="15.5" y="9.8" width="5" height="3.7" rx="1"/><path d="M1.6 14.8h20.8l-2.3 5.3a2.3 2.3 0 0 1-2.1 1.4H6a2.3 2.3 0 0 1-2.1-1.4z"/>`],
  clock: ['indigo', `<circle cx="12" cy="12" r="9.7"/>${line('M12 6.8V12l3.5 2.3', 2.2)}`],
  undo: ['slate', `<rect x="2" y="4" width="20" height="16" rx="3" ${soft}/><path d="M9.5 16.5 5 12l4.5-4.5M5.5 12H18" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`],
  menu: ['slate', `<rect x="3.5" y="5" width="17" height="2.8" rx="1.4"/><rect x="3.5" y="10.6" width="17" height="2.8" rx="1.4"/><rect x="3.5" y="16.2" width="11" height="2.8" rx="1.4"/>`],
} as const satisfies Record<string, readonly [keyof typeof HUE, string]>;
export type GlyphName = keyof typeof GLYPHS;

/** A colour icon. It always stands next to its word, so screen readers skip it. */
export function Glyph({ name, size = 26 }: { name: GlyphName; size?: number }) {
  const [hue, svg] = GLYPHS[name], [g1, g2] = HUE[hue];
  return (
    <span className="glyph" aria-hidden="true" style={{ '--g1': g1, '--g2': g2, width: size, height: size, borderRadius: Math.round(size * 0.29) } as React.CSSProperties}>
      <svg width={Math.round(size * 0.62)} height={Math.round(size * 0.62)} viewBox="0 0 24 24" fill="#fff" dangerouslySetInnerHTML={{ __html: svg }} />
    </span>
  );
}
