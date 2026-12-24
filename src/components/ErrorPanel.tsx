'use client';
import Link from 'next/link';

export function ErrorPanel({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <>
      <header className="page-head"><h1>Something went wrong</h1></header>
      <div className="card pad stack" role="alert">
        <p>The system could not finish that. What was saved before is safe. Check whether your last change was saved before you repeat it. Files must be under 20 MB.</p>
        <div className="row"><button type="button" className="btn acc" onClick={reset}>Try again</button><Link className="btn" href="/dashboard">Command Center</Link></div>
      </div>
    </>
  );
}
