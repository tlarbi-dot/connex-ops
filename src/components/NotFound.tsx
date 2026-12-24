import Link from 'next/link';

export function NotFound() {
  return (
    <>
      <header className="page-head"><h1>This page does not exist</h1></header>
      <div className="card pad stack">
        <p>The address may be wrong, or the record was removed from the lists. Nothing is lost: search for the file number or the BL in Shipments.</p>
        <div className="row"><Link className="btn pri" href="/shipments">Search shipments</Link><Link className="btn" href="/dashboard">Command Center</Link></div>
      </div>
    </>
  );
}
