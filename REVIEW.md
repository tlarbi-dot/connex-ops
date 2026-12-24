# Review of the web app, before the redesign

Nothing in the app was changed for this review. Part 1 is the checklist every later step is tested against.

## 1. Features that must still work

**Login and access**
- [x] Separate login page, then the dashboard. Signed-out visitors are sent to login
- [x] One-time password for new staff, with a reminder to change it. Own password and profile under Account
- [x] Seven roles. Viewers read only. Finance page for managers and Finance. Import, limits and staff for managers

**Command Center**
- [x] Alert bar, ten linked figures, Needs attention, open files by stage, TEUs by month
- [x] Arriving soon, workload by officer, live activity (refreshes itself), open exceptions, money box, latest changes for managers

**Shipments**
- [x] List with 12 saved views, search, six filters, pages, Excel and CSV download
- [x] Bulk change of officer and of four dates
- [x] Open a file by hand, with a warning when the BL is already in use. Automatic file number
- [x] Status board with filters, one-click next step and move to next stage

**One shipment file**
- [x] Header, nine stages, five key facts, next action, move stage with note and evidence, archive
- [x] Steps: 14 dated steps, start, done, undo, not needed, time taken, waiting on
- [x] File details; containers with free time and gate dates; documents with originals, custody and handover
- [x] Payments, cash, costs and invoices; transport and warehouse; exceptions; comments; history

**Drop a folder**
- [x] Reads PDF, scans, photos, Word, Excel, emails and zip files. Sorts by shipment, finds or opens the file
- [x] Staff check first. Existing values are kept. Same paper is not filed twice. Optional draft duty payment

**Money**
- [x] Payment requests: draft, submit, approve or reject within limits, pay, receipt. Nobody approves their own
- [x] Cash advances: request, approve, issue, retire. Invoices with part payments
- [x] Finance page in USD or GHS. Price lists that price new files

**Other**
- [x] Exceptions with four levels, actions, warehouse stock and movements, customers
- [x] Performance, weekly report with print, register import
- [x] Approval limits, rates, targets, step hours, expected papers, staff and logins, change log

## 2. Static or not really working

No mock lists, sample figures or drawn charts were found in the app code. These values are fixed in code or have no effect:

| # | What | Where |
| --- | --- | --- |
| S1 | "Customer invoice: days overdue" and "Days allowed from delivery to invoice" are saved but not used | Limits & thresholds |
| S2 | Margin colours change at fixed 80% and 65% | Finance |
| S3 | Default port "Tema" and currency "USD" are fixed | Open new file |
| S4 | Shipping lines, customs regimes and "waiting on" reasons are fixed lists | Several forms |

Limits for write-offs, extra credit and discounts are marked "Guidance only". That is by design: no screen carries out those approvals.

## 3. Faults

| # | Fault | Effect |
| --- | --- | --- |
| F1 | Warehouse stock is added up from the latest 1,000 movements only | **Wrong stock** once there are more |
| F2 | Open actions are picked from the first 200 actions, including finished ones | Open actions disappear once there are more than 200 |
| F3 | Payments and customer invoices stop at 1,000 open rows; cash at the latest 200 | Older rows, and "with officers now", can be missed |
| F4 | File lists in Exceptions stop at 1,000 files | Older files cannot be chosen |
| F5 | On a phone the menu fills the whole first screen, so the page starts about 1,100 px down | Phones are not practical |
| F6 | The dashboard is 28 px too wide on a phone | Sideways scrolling |
| F7 | On a tablet, stage names print over each other | Hard to read |
| F8 | The top menu loads every shipment on every page | Will slow down as files grow |

## 4. Design problems

- D1 Orange is the main button, the links, the progress and the menu badges at once, next to red and amber warnings. Nothing stands out
- D2 Ten equal boxes on the dashboard; equal white cards everywhere
- D3 No loading screens, and no page of its own for a wrong address
- D4 Tables only scroll sideways on phones
- D5 On a shipment, the next-action form pushes the steps below the first screen
- D6 Low contrast on the initials circles (found on all 26 screens checked), some scroll areas cannot be reached by keyboard, no "Skip to content", many small links
- D7 178 one-off style settings in the code instead of shared components
- D8 No dark mode

## 6. Result (v0.3)

The list above is the state before the work. Since then:

| # | Result |
| --- | --- |
| S1 | Both settings now work. Overdue invoices turn amber and red on Payments and Finance; delivered files without customs clearance get their own invoicing deadline |
| S2 | The levels are in Limits & thresholds |
| S3 | Port and currency are in Limits & thresholds, "What a new file starts with" |
| S4 | Customs regimes are in Limits & thresholds. The fixed list of shipping lines is gone. **"Waiting on" stays fixed:** the database checks it and the automation uses it |
| F1–F4 | Fixed. Tested with 1,500 movements, 300 finished actions and 1,100 unpaid invoices |
| F5–F7 | Fixed. No screen is too wide on phone, tablet or computer |
| F8 | The menu now loads working files only, not closed ones |
| D1–D8 | Done, following DESIGN.md |
