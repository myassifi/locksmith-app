# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
One person: the owner of Heat Wave Locksmith, a solo mobile automotive locksmith. They use the app mostly on a phone, standing at the customer's vehicle or in the van between jobs, often one-handed and interrupted. Desktop use is occasional: reviewing stock, importing supplier invoices, checking the month.

Accounts are created by an administrator; there is no public signup and no multi-user team.

## Product Purpose
Run the day-to-day of a mobile car-key business: log jobs, know which key or fob fits the vehicle in front of you, and keep the van's stock accurate so the right part is on hand. Success means the operator closes out a job on their phone in under a minute, and the stock count in the app matches the stock in the van.

## Positioning
A generic job or invoicing tool doesn't know keys. This one is built around the two things that decide a car-key call-out:
1. **The right key for the vehicle:** inventory is indexed by make, model, year range, FCC ID, chip/key type and SKU, so the matching fob, blade or remote can be found from the vehicle.
2. **Never running out:** using a part on a completed job takes it out of stock automatically, every change is logged with a reason, low stock feeds a reorder list grouped by supplier, and supplier PDF invoices restock items in bulk.

## Operating Context
- **The job sequence:** vehicle → identify key (FCC ID, year, key type) → cut/program → charge → part leaves stock → receipt.
- **Job types** include smart key programming and other automotive key services. Status runs pending → in progress → completed → paid (or cancelled).
- **Stock:** stock goes down only when a job is marked completed or paid, and goes back if that job is reopened, cancelled or deleted. Manual adjustments record a reason (purchased, used, damaged, returned, correction).
- **Supplier invoices:** PDFs from KEY4, Transponder Island and locksmithkeyless.com; other suppliers go through a generic parser. Each import has a review step before stock changes.
- **On the road:** call, text and map directions from the job or customer.
- **Customers:** customer records carry a follow-up date.

## Capabilities and Constraints
- React + Vite + Tailwind + shadcn/ui frontend; Express + Prisma (Postgres) backend on Railway; live updates over Socket.IO.
- Edits use version checks (a stale screen gets "refresh and retry"), and saves are safe to retry because each request is applied only once.
- Terminology: SKU, FCC ID, key type, module, make/model/year range, low-stock threshold, materials, job type.
- Prices and costs are in USD.
- **Undecided:** whether "paid" should be selectable in the job form; whether receipts are sent by text, email or print.

## Brand Commitments
- Name: **Heat Wave Locksmith** (short form "Heat Wave"), with a flame mark in the current app.
- A visual redesign is approved (2026-12-17). The layout follows the parts-catalogue direction.
- **Colours and font are pinned (2026-12-17):** they match the owner's "All in One" app (aio.clicatlas.com).
  - Dark: background #111317, panels #1a1d23 / #22262d, borders #2f343c, text #e6e8eb, muted #9aa1ab, blue accent #6b9bff (soft #1e2a45).
  - Light: #f5f6f8 / #ffffff / #e2e5ea / #1d2129 / #6b7280, accent #2563eb.
  - Font: the system UI font (-apple-system, Segoe UI, Roboto).
  - Theme follows the device's light or dark setting.
  - The orange flame stays as the logo.

## Evidence on Hand
- Real invoice text sample: `test.txt` (a KEY4 invoice line).
- No testimonials, pricing claims or customer data to quote. Don't invent any.

## Product Principles
1. **The vehicle comes first.** Anything about a key starts from make, model and year, because that's how the work arrives.
2. **Stock is the truth.** Every action that changes a count says what it'll change before it happens and can be undone afterwards.
3. **Built for one thumb.** The common field task (close out the job I just did) fits one phone screen, with primary actions in reach.
4. **Operational before analytical.** Today's jobs, call-backs and what to reorder come before charts.
5. **The trade's own words.** FCC IDs, chip types and key types are shown and searchable, not hidden behind generic labels.

## Accessibility & Inclusion
WCAG 2.1 AA as the baseline: full keyboard operation, labeled controls, 4.5:1 text contrast, 44px touch targets, and outdoor readability on a phone in daylight.
