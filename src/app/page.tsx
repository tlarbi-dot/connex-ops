import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { homeOf } from '@/lib/roles';

export default async function Home() { redirect(homeOf((await getMe())?.profile?.role)); }
