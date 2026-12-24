'use client';
import { ErrorPanel } from '@/components/ErrorPanel';
export default function Failed(props: { error: Error & { digest?: string }; reset: () => void }) { return <main className="main"><ErrorPanel {...props} /></main>; }
