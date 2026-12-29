# CONNEX Operations Platform (v0.3)

Web app for the CONNEX Africa clearing and forwarding team. Next.js in front, **Supabase** behind: logins (Auth), data (PostgreSQL) and documents (Storage).

## Set up

You need a Supabase project and, to run it on a computer, Node.js 22 or newer.

**1. Create the database.** In Supabase open SQL Editor > New query, paste the file and press Run.

| Your project | Run |
| --- | --- |
| New and empty | `supabase/paste-in/1_NEW_PROJECT.sql` |
| You already ran the December 14 file | `supabase/paste-in/3_ONLY_IF_YOU_ALREADY_RAN_THE_DECEMBER_14_FILE.sql` |
| Test project, with 5 sample shipments | also `2_OPTIONAL_SAMPLE_DATA.sql`, after file 1 |

Do not put sample data in the project you will use for real work: nothing can be deleted, only archived.

**2. Switch off public sign-ups.** Authentication > Sign In / Providers > turn off "Allow new users to sign up".

**3. Make yourself the first manager.** Follow the three lines in `supabase/paste-in/4_MAKE_YOURSELF_MANAGER.sql`.

**4. Give the app its three values.** The address is under the Connect button; the two keys are under Settings > API Keys.

| Name | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key |
| `SUPABASE_SECRET_KEY` | Secret key. It bypasses every permission: never share it or put it in GitHub |

*Online:* enter them in the settings of your web host **before** the first build. Any host that runs Next.js works.

*On a computer:* copy `.env.example` to `.env.local`, fill it in, then run these and open http://localhost:3000.

```bash
npm install
```

```bash
npm run build
```

```bash
npm start
```

**5. First day in the app**

1. Limits & thresholds: replace the placeholder approval limits, exchange rates and service targets.
2. Import register: choose the Excel register. You see what will happen before it is saved.
3. Staff & logins: officers from the register are listed without a login. Add their email, then create it.
4. Customers: check the price lists that came with the register.

## Dropping a folder

Papers may be PDF, scans, photos, Word, Excel, emails (.eml) or zip files. For each shipment the system:

- sorts the papers by BL / AWB, declaration, container or file number, and names each type;
- finds the open file they belong to, or prepares a new one with customer and officer;
- fills in BL, vessel, ports, dates, shipper, cargo, packages, weight, HS codes, containers, sizes and seals;
- completes the steps that a dated paper proves (permit, BOE, assessment, duty receipt, release, POD);
- can prepare a draft duty payment from the assessment.

Nothing is saved until an employee has checked it, and what is already on a file is never overwritten by itself. Papers are read in the employee's browser; no outside reading service is used. Clear PDFs read well. Poor scans need more typing, and handwriting is not read.

## Who can do what

| Role | Can |
| --- | --- |
| Viewer | Read only |
| Officer | Work on any file, request payments and cash |
| Desk Lead | Also approve and reject, within limits |
| Finance | Also record payments and issue cash |
| Operations Manager, Admin | Also archive, manage staff and thresholds, see the change log |
| Managing Director | All of that, and the only one who can change approval limits |

The database enforces these rules, not only the screens:

- Nobody approves their own payment request or cash advance.
- Whoever asked for a payment cannot mark it paid.
- An officer with an overdue cash advance cannot get a new one.
- Retiring a cash advance needs at least one receipt, unless nothing was spent.
- Only the Managing Director changes approval limits, or appoints another Managing Director. While there is none who can sign in, a manager may appoint the first one.
- Every new file has one officer and one desk lead. They can be changed, not removed. The desk lead is a Desk Lead, the Operations Manager or the Managing Director. Files from the Excel register may come in without them and are listed under "No officer or desk lead".
- Every open file has a next action, a person and a due date. What is left empty is filled in from the next step.
- A file has one of 14 statuses. The database sets them from what the team records; anyone who can edit may also choose one by hand, with a reason.

  | Status | Set when |
  |---|---|
  | New | the file is opened |
  | Documents Pending | the first customer paper is in and others are missing |
  | Documentation in Progress | no customer paper is missing, or permits are applied for, or the BOE is submitted |
  | Assessment Completed | the BOE is assessed |
  | Payment Pending | a duty payment is submitted for approval |
  | Clearance in Progress | the duty is paid |
  | Release Pending | the duty and the shipping line are both paid |
  | Released | customs cleared, or the last container left the port |
  | Transport Arranged | a truck is booked, or trucks are received |
  | In Transit | a truck is dispatched |
  | Delivered | the last truck delivered |
  | Invoicing Pending | a draft invoice exists |
  | Invoiced | the invoice is issued |
  | Closed | the file is closed |

  Export files normally pass by Payment Pending and Release Pending. Transport and warehouse files pass by the customs statuses.
- Every status change keeps a note or a file as evidence. When the system moves a file by itself (duty paid, last container out, last truck delivered, invoice issued, papers read) it writes down why. The status history cannot be changed.
- Containers are red from 3 days before the end of free time, amber from 5. Change this in Limits & thresholds.
- Approvals must be within the role's limit. Other currencies are converted with the `fx_to_ghs` setting.
- Payee and amount are frozen once a request is submitted.
- Nothing is deleted. Rows are archived, and every change is logged.

**The limits and exchange rates are placeholders. Set the real ones in Limits & thresholds before live use. The limits need a Managing Director: choose that role for the right person in Staff & logins.**

## For developers

The look of every screen follows `DESIGN.md`. `REVIEW.md` lists every feature and what was fixed.

| Command | What it does |
| --- | --- |
| `npm run db:start` | Local Supabase (needs Docker) |
| `npm run db:reset` | Rebuild it from `supabase/migrations` and `seed.sql` |
| `npm run db:types` | Regenerate `src/lib/database.types.ts` |
| `npm run typecheck` | Type check |
| `npm test` | Tests of the document and Excel readers |
| `npm run test:security` | Tries to break the permission rules through the API. Local stack only |

A nightly job in the database marks unpaid invoices and unretired cash as overdue, if the `pg_cron` extension is available. The screens work this out themselves, so nothing breaks without it.

Finance figures are hidden from other roles on the Finance page only. Active staff can still see the price and margin of a single file.
