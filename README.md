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
| `ANTHROPIC_API_KEY`, `REPORT_AI_MODEL` | Only for the Management report: a key from the Claude Console and the name of the Claude model |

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

A customer is added only once. "Ltd", "Ghana", dots and capitals make no difference: adding a name that is already here opens that customer, and a folder or the Excel register uses the customer it finds.

## Who can do what

| Role | Can |
| --- | --- |
| Viewer | Read only |
| Officer | Work on any file, request payments and cash |
| Support Team Leader | The same as an officer, for all desks, and shares out the work of the support team. Never approves |
| Documentation Officer | Papers, permits and BOE steps on all files, the arrival date, and adding containers (not changing them) |
| Customer Service Officer | Customers, comments, asking for papers and recording that they came in |
| Field Clerk | Containers, trucks, deliveries, warehouse movements, photos and their own cash advances. Sees no prices |
| Invoicing Officer | Cost lines and invoices |
| Desk Lead | Also approve and reject, within limits |
| Finance | Also record payments and issue cash |
| Operations Manager, Admin | Also archive, manage staff and thresholds, see the change log |
| Managing Director | All of that, and the only one who can change approval limits |

Documentation, Customer Service, Field Clerks and Invoicing can read all files (a Field Clerk without the amounts), comment, report a problem and add a paper. They change only their own part.

**Drop a folder** is for every role except Viewer. It opens a new file completely, whatever the role. On a file that is already there, these four roles fill the empty boxes, and what others wrote stays. The draft duty payment is offered only to roles that may ask for payments.

Everyone but a Field Clerk can set the next action of a file.

The database enforces these rules, not only the screens:

- The Support Team Leader, Documentation, Customer Service, Field Clerks and Invoicing never approve, reject or pay, whatever the limits say.
- A Field Clerk cannot read prices, margin, payments, invoices, price lists or truck rates, nor open commercial invoices, duty assessments, receipts and papers attached to a payment, unless they added the paper themselves. They see only their own cash advances. Demurrage and detention charges on a container are shown, because clerks record them.
- An Invoicing Officer raises and issues invoices. Money received is recorded by finance or a manager.
- Nobody approves their own payment request or cash advance.
- Whoever asked for a payment cannot mark it paid.
- An officer with an overdue cash advance cannot get a new one.
- Retiring a cash advance needs at least one receipt, unless nothing was spent.
- Only the Managing Director changes approval limits, or appoints another Managing Director. While there is none who can sign in, a manager may appoint the first one.
- Every new file has a Shipment ID, opened by hand or with a folder. It can be changed under File details, not removed, and two files never have the same one. Letters, numbers and dashes. Files from before this rule may stay without one until somebody adds it. Draft waybills follow a new ID, printed ones stay as they are. The Excel register finds its files by this ID.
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
- Files, payment requests, cost lines and invoices keep their own exchange rate (GHS for 1 unit). It starts from Limits & thresholds and can be typed over on the record. A later change in the settings does not alter older records. Cash advances, truck rates, demurrage and detention are in GHS.
- Approvals must be within the role's limit. For other currencies the higher of two rates counts: the one on the request and the one in the settings. So a low typed rate does not get a payment past the limit.
- Discounts, write-offs and extra credit follow the limits too. Within your limit the change is saved. Above it the old value stays and a request waits under Payments (also on the file or the customer) until somebody with a high enough limit approves it, or rejects it with a reason. Nobody approves their own request, but they may withdraw it. Everything is in the audit log.
  - **Discount on a quote (%)**: the quote against the customer's price list, and all issued invoices of a file together against its quote. An invoice above the limit stays a draft. So a part invoice also asks for approval.
  - **Write off costs (GHS)**: all costs of one file together that are not billed to the customer. Until approved the cost is billed.
  - **Extra credit (days)**: days added to a customer's credit terms, or an invoice due later than those terms. A new customer starts at 0 days. Several small steps count together.
  - Without a price list or without containers there is no list price, so the quote is not stopped and the file says so.
  - What was there before this rule, and the Excel register, is not checked.
- Payee, amount and exchange rate are frozen once a request is submitted.
- Nothing is deleted. Rows are archived, and every change is logged.

**The limits and exchange rates are placeholders. Set the real ones in Limits & thresholds before live use. The limits need a Managing Director: choose that role for the right person in Staff & logins.**

## On the phone: My work

- The menu has drop downs: Home, Operations, Finance & accounting, Warehouse, Reports and Admin. The group of the current page is open; what a person opens or closes is remembered on their device (`src/components/NavGroup.tsx`). Payments and Cash advances share one item, and so do Warehouse and Waybill: the buttons at the top of those pages switch between them.
- A read from the database that gets no answer in 8 seconds is asked once more; a save never is (`src/lib/supabase/patient.ts`). `src/proxy.ts` checks the login by its signature, and every page and action must call `requireMe`.
- **Shipments & files** opens into Import (import, warehousing, ex-warehouse), Export (export, re-export) and Transit (transit, transshipment). The customs regime decides, else the service (`src/lib/regime.ts`). A plain import or export is stored without a regime.
- A Field Clerk starts on **My work** (`/field`): their own tasks, their cash, the trucks that are moving, delivery photos that are missing, containers in port and empties to return. Late and nearly out of free time comes in red. Everybody else who works on containers and trucks finds the same page in the menu as Field work.
- A file opens with big buttons: take a photo, write a note, report a problem, ask for cash, goods in or out, left the port, truck left, delivered, empty returned. "Full file" opens the normal page.
- Every file box in the app has a camera button on a phone or tablet. A phone photo is made smaller before it is sent (about 0.5 MB).
- When the internet drops, photos and typed text stay on the screen and can be sent again. Pages do not open without internet.
- A truck delivered without a photo stays on the list until the photo is in. The time of the delivery does not change.

## Monthly dashboard

**Monthly dashboard** (`/reports/monthly`, for the Managing Director only, and the people they choose with the lock button on the page) shows one month next to the month before: volume, revenue, cost, net profit, margin, statistics, every customer, and up to twelve months of history.

- Choose a customer, or click a name, to see the same page for that customer alone.
- A file counts in the month it was finished: its **operation date**, else the day it was cleared (without customs clearance: delivered, else invoiced). A file that is not cleared moves on to the next month by itself. **Came in** shows the months as Finance does, by pre-alert date.
- **Files worked on**: open from before + came in = finished + moved on. **Expected**: files that move on, new files as in the last three full months, and finished files still to be invoiced.
- The operation date is under File details, Trucks and clearance, or for many files at once under Shipments. The database refuses it before a file is cleared, before the cleared date and more than a month ahead, and takes it out when the file is opened again.
- Who may open the page is the setting `access.monthly`. The database lets only the Managing Director change it. It protects this page; managers, finance and viewers still see prices on Finance.

### Cash flow forecast and Aging report

- **Cash flow forecast** (`/reports/forecast`, rules in `src/lib/forecast.ts`): money still to be paid per week or month. Estimate per file = (rate 20ft × number of 20ft + rate 40ft × number of 40ft + flat rate) × exchange rate + % of the CIF value. Pay by = ETA + the timing of the charge.
- A charge that is booked on the file replaces its estimate; then only the unpaid part counts, on the deadline of its payment request. Released and cleared files have no estimates left. Files without an ETA, container size or CIF value are listed, not guessed.
- **Demurrage forecast** (`/reports/forecast/demurrage`, rules in `src/lib/demurrage.ts`): imports by sea, per container per day after the free days, in three levels. It is worked out up to today and up to the day the containers are expected to leave. It is not in the cash amounts until someone clicks “Add it” (`?dem=1`), because without an arrival date it rests on the ETA only.
- Rates and the charges per customer are the setting `forecast.assumptions`, filled in on `/reports/forecast/assumptions`. Managers change them; a Field Clerk cannot read them. The migration leaves them empty.
- Only the Managing Director and the people in the setting `access.forecast` see the page.
- **Aging report** (`/reports/aging`, rules in `src/lib/aging.ts`): files over 30 days not cleared (from arrival), cleared but not invoiced, invoiced but not closed, or idle. Everybody who is signed in can open it; a Field Clerk sees no amounts.
- Cleared, delivered, invoiced and days: what was done in that month.
- A month that is not over is compared with the same days of the month before.
- Cost is what is booked as our own cost, else the planned cost. The page says how many files have costs booked, no price or no cost.

## Management report

**Management report** (`/reports/management`, for the same people as the Monthly dashboard): choose a month or a week, and Claude writes the main message, a summary, what went well, concerns and action points. The report is saved, can be changed, printed or saved as PDF, and each action point can be put on the team's open actions.

- The app works out every figure (`src/lib/management.ts`); the AI only writes the text. The figures are those of the Monthly dashboard with “Finished”.
- Customers, staff and files are sent as “Customer A”, “Officer 1” and “File 1”, and the names are put back afterwards. Text that people typed is never sent.
- A number in the text that is not in the figures is shown in a warning above the report, until somebody marks it as checked.
- At most 10 reports in 24 hours, to keep the cost down.
- It needs `ANTHROPIC_API_KEY` (a key of the Claude Console, with credit) and `REPORT_AI_MODEL` on the server. Without them the page says that the AI is not switched on. `src/lib/ai.ts` makes the request.
- The database lets nobody else read the reports, also not in the audit log.

## Check ICUMS

At the top of **File details**. Somebody searches the BL number on the public Cargo Tracking page of ICUMS, copies the whole result and pastes it. `src/lib/icums.ts` reads the text in the browser, and the screen shows what the file says beside what ICUMS says. Empty boxes are ticked, boxes that differ are not, and only ticked boxes are saved. When the history shows "Gate Out" or "Gate Out Confirm End" (and no later gate in), or for a file in the Export group "Gate In" or "Gate In Confirm End", that day is offered as both Customs cleared and Delivered; those two are ticked even when the file has another date. A result for another BL number is refused. Containers are behind a second tab on ICUMS, so they need a second copy.

The app does not visit ICUMS itself: that site refuses requests that do not come from its own pages. With permission or an official connection, `readIcums` can stay as it is and only the paste box changes.

## The accounts of a file

**Payments & money** of a shipment starts with its financials: expected, actual, accrued and total for our fee and for every cost line, and the profit.

- **Cost lines**: shipping line, terminal, EPA fee, GSA fee, COC, phyto fee, demurrage, detention, duty, UCL, state warehouse rent, port charges, transport, warehouse, and others with a description.
- A cost is **accrued** while it is expected and has no bill, **to pay** once the actual amount is known, then **part-paid** or **paid**.
- **Outlay** is what Connex pays for the customer. Every cost is outlay unless the tick is taken away. It is billed back at cost, without VAT, and never changes the profit. A cost of Connex itself lowers it, at the exchange rate of each cost. Above the write-off limit, such a cost first waits for approval.
- **Inlay** is our income: our fees (agency, customs clearance, documentation, handling, transport and others; `shipments.fee_lines`, their sum is `quoted_amount`) and the **disbursement fee**, a percentage of the outlay agreed with each customer (`customers.disbursement_pct`, set by finance or a manager). The database keeps the disbursement fee of a file up to date (`shipments.disbursement_fee`); a new percentage counts for files that are not invoiced yet.
- **VAT** is charged on the whole inlay, also on the disbursement fee. It is not revenue. VAT and the lowest and highest disbursement fee are in Limits & thresholds (setting `billing`).
- **An invoice** is outlay + our fees + disbursement fee + VAT (`src/lib/billing.ts`; the database checks the sum). **Revenue** is the inlay without VAT: what is invoiced, else the fees and the disbursement fee. A discount is measured on our fees alone. Invoices from before this rule keep their amounts.
- Until an own cost is booked, the planned cost (price list, register or File details) counts. The same figures are used on Finance and the Monthly dashboard.
- Every **payment request** belongs to a cost. Asking for a payment books the cost if it is not there yet (also from Drop a folder), paying it fills the actual amount, and rejecting it takes a cost away that was only booked for it.
- Finance or a manager can mark a cost as paid without a request (for example from a cash advance), but not a cost they booked themselves.
- Everyone except Field Clerks and viewers books costs. A cost with a payment cannot be removed; removed costs stay in the history.

## Permits, port payments and delays on a file

Under **Details** of a shipment:

- **Permits needed** is a list with ticks; another name can be typed. Each permit has its own date submitted and date approved. The boxes for the whole file follow: applied is the first submission, approved is the last approval once every permit is approved, and the status says Submitted, Partially Approved or Approved.
- A file from before this list shows its one pair of dates for each permit. Nothing is stored until somebody changes a permit. If only a part was approved, the approval dates stay empty, because nobody recorded which part.
- **Shipping line and terminal payments**: payment requested, payment done and DO requested for the line; charges requested and paid for the terminal. A payment request with payee type Shipping Line or Terminal fills an empty "requested" when it is submitted and an empty "paid" when it is paid. GPHA does not count as Terminal.
- Every part has its own **reason for delay**. Everybody who works on files may fill it in. They are in the Excel of Shipments and in the change log.

## Customer SOA (statement of account)

- `/statements` lists what every customer owes and how old it is; `/statements/[id]` is the statement of one customer, to print, save as PDF or download as Excel. Managing Director only (`canSeeBooks`).
- The rules are in `src/lib/soa.ts`. Every file that is Invoiced **or Closed** counts as owed until a payment is recorded. A file with issued invoices shows one line per invoice; a file without one (the register) shows its price. Files without a price are named, not counted.
- A payment on an invoice stays on the invoice. A payment on a file without an invoice is a row in `customer_receipts`: only the Managing Director reads and adds them, never more than is owed, and a wrong one is taken back (archived), not changed.
- The invoice list on Payments and the Money card on the Command Center hold only the invoices made in the app.

## Commercial: quotations and the tracker

- `/commercial/quotations` lists the quotations with price, cost and profit; `/commercial/tracker` shows when each one was requested and sent, what the client answered and the next follow-up. For the Managing Director and the people they choose with the button on these pages (setting `access.commercial`, `can_see_commercial()` in the database). A Viewer on that list can only look; a Field Clerk never gets in. The change log follows the same rule.
- Draft → Sent → Accepted or Declined. Only a draft can be changed: "Change the quotation" turns a sent one into a draft again with the next revision number. Declined needs a reason.
- Every line has our cost (in its own currency) and the price for the client. Profit and margin are before tax and are worked out while typing (`src/lib/quotation/parts.ts`) and again by the database (`private.quotation_rules()`). A line without a cost is named, because the profit then looks too high.
- Rates of suppliers (`/commercial/rates`, tables `rate_suppliers` and `supplier_rates`): on a draft quotation the team writes down who was asked, and what they charge when they answer, with currency, Incoterm and last day. "Use this rate" puts those lines on the quotation as our cost and works out the price: markup = a part on top of our cost, margin = a part of the price. Each line keeps who gave the rate. Using the same rate again replaces its lines; a later change of the rate does not change the quotation by itself.
- The PDF (`/quotation-pdf`) has no cost, supplier, profit or team notes on it, and says DRAFT until the quotation is marked as sent.
- "Sent" sets a follow-up after 3 days, which can be changed. Each contact is a row in `quotation_followups` and sets the next date. The number in the menu counts the follow-ups of today and earlier.

## Main currency

Cedis. New files, Finance, Customer SOA, the Monthly report and the Management report start in GHS, with a USD button. Every record keeps its own currency and exchange rate; other currencies are converted at the rate of the record. The rate for new records is in Limits & thresholds. A statement for a customer stays in the currency of the invoice.

## Waybill (CMR)

The page **Waybill (CMR)** holds the proof of delivery of every truck, in the layout of the WAYBILL-CMR sheet of the register.

- Booking a truck prepares its waybill. The file, the container, the truck and the last delivery to the same customer fill it in. For files without trucks, press New waybill: one for each container, or as many as you type.
- A truck number that was used before brings its driver, phone, licence and transporter. Weight and packages are filled in only when the whole file goes on one truck.
- The number is date-file-last 5 of the container, e.g. 20260115-200123-45678. It follows the date and container until the first print or download, then it stays.
- Print opens the PDF with the print window. Download saves it. Tick several to print them together.
- The signed copy: add the photo on the waybill, or with **Delivered** on the phone. The truck is then delivered and the waybill is complete and locked. Only a manager can still correct it.
- Statuses: Draft, Printed, Signed, Cancelled. Nothing is deleted. A cancelled truck cancels its waybill.
- Everyone reads and prints waybills (they hold no prices). Whoever may change papers fills them in. Managers set the company numbers and the days for claims.

## Sign-in code

- A second lock: after the password, a 6-number code from an authenticator app on the phone (Google or Microsoft Authenticator, free). Connect it on **Your account**. Each person can connect two phones, so one is a spare.
- The Managing Director can require it from everybody in **Staff & logins**, after connecting their own phone. People without a phone connect one at their next click.
- Lost phone: a manager presses **Reset code** beside the name. Only a Managing Director can reset another Managing Director.
- The database checks the code too (`sign_in_step()`): with the password alone, no table, paper or function gives anything. Requires the authenticator app switched on in Supabase under Authentication > Multi-Factor.
- Do not switch on CAPTCHA in Supabase: the sign-in page does not support it yet, so nobody could sign in.

## Dates and Excel

- Dates read DD/MM/YYYY everywhere, whatever the language of the computer or phone. Type them (05/01/2027 or 5/1/27, day first) or use the calendar button. Times are Ghana time (GMT).
- Every list has an Excel button. The file holds what is on the screen, with the same filters and only what that person may see. Dates are real Excel dates, and amounts are exact numbers with their currency, exchange rate and value in GHS.
- The Excel button on Shipments and on the Status board gives every column of each file.

## For developers

The look of every screen follows `DESIGN.md`. `REVIEW.md` lists every feature and what was fixed.

| Command | What it does |
| --- | --- |
| `npm run db:start` | Local Supabase (needs Docker) |
| `npm run db:reset` | Rebuild it from `supabase/migrations` and `seed.sql` |
| `npm run db:types` | Regenerate `src/lib/database.types.ts` |
| `npm run typecheck` | Type check |
| `npm test` | Tests of the document and Excel readers, dates and exchange rates |
| `npm run test:security` | Tries to break the permission rules through the API. Local stack only |
| `npm run test:code` | The same for the sign-in code. Local stack only |

A nightly job in the database marks unpaid invoices and unretired cash as overdue, if the `pg_cron` extension is available. The screens work this out themselves, so nothing breaks without it.

The Finance page and **Customer SOA** (`/statements`) are for the Managing Director only (`canSeeBooks`). Payments and cash advances stay open for the office. Other active staff can still see the price and margin of a single file, except Field Clerks. Who works on what is in `can_work()`, `can_see_prices()` and `private.file_parts()` in the database; `src/lib/roles.ts` repeats it to choose which buttons to show.
