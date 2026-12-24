// Creates the first manager login.  Usage: npm run admin -- you@company.com "Your Name" ["Operations Manager"]
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';

const [email, name, role = 'Operations Manager'] = process.argv.slice(2);
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY;
if (!email || !name) { console.error('Usage: npm run admin -- email "Full Name" ["Role"]'); process.exit(1); }
if (!url || !key) { console.error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local'); process.exit(1); }

const sb = createClient(url, key, { auth: { persistSession: false } });
const { data: found } = await sb.from('profiles').select('id, user_id').ilike('email', email).maybeSingle();
if (found?.user_id) { console.error('That person already has a login. Reset the password in Staff & logins.'); process.exit(1); }
if (!found) {
  const { error } = await sb.from('profiles').insert({ email: email.toLowerCase(), full_name: name, role, desk: 'Management', active: true });
  if (error) { console.error(error.message); process.exit(1); }
}
const password = process.env.ADMIN_PASSWORD ?? 'Cnx-' + randomBytes(9).toString('base64url');
const { error } = await sb.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name, must_change_password: !process.env.ADMIN_PASSWORD } });
if (error) { console.error(error.message); process.exit(1); }
console.log(`Login created for ${email}. One-time password: ${password}`);
