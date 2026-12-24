-- CONNEX ERP: make yourself the first manager.
-- 1. In Supabase: Authentication > Users > Add user > Create new user. Enter your work email and a password, tick "Auto Confirm User".
-- 2. Change the email and the name below to yours, then Run. It should show one row.
update public.profiles
   set active = true, role = 'Operations Manager', desk = 'Management', full_name = 'Your Name'
 where email = 'you@yourcompany.com'
returning full_name, email, role, active;
