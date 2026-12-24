/** The outline of the page that is coming. It appears only when loading takes longer than a moment. */
export function PageLoading() {
  return (
    <>
      <header className="page-head"><div className="stack loading"><span className="skel" style={{ width: 120 }} /><span className="skel" style={{ width: 240, height: 34 }} /></div></header>
      <div className="stack loading" role="status"><span className="sr">Loading…</span>
        <div className="card pad stack">{[70, 100, 92, 100, 84, 96].map((w, i) => <span key={i} className="skel" style={{ width: `${w}%`, height: i ? 22 : 26 }} />)}</div>
      </div>
    </>
  );
}
