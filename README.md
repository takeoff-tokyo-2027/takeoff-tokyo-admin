# Takeoff Tokyo staff app

Staff sign in at **https://a.takeoff-tokyo.com/**. The React app calls its own Cloudflare Worker. Public checkout, attendee accounts, sponsor payment pages, Stripe webhooks and the email outbox consumer run on the main website. Both applications use the same Supabase schema for each environment.

## Local setup

To run both Workers in one tmux session, install dependencies in both app repos, start Docker, then run `npm run local:tmux -- --without-stripe` from the sibling website checkout. For payment forwarding, use `npm run local:tmux` with a configured Stripe sandbox and the Stripe CLI. The launcher builds the staff app with the public site URL and shared local credentials. Sign in as `admin@example.com` at http://127.0.0.1:8789 with the code from http://127.0.0.1:54324. See the [website launcher guide](https://github.com/takeoff-tokyo-2027/takeoff-tokyo-main-website#local-testing).

### Manual startup

Use Bun 1.4.2 and Node 24. Run `bun install --frozen-lockfile`. Check out `takeoff-tokyo-supabase` alongside the apps. In the public website checkout, `local:start` starts Supabase and applies both migration phases. Then `local:prepare` writes the local settings to `.env.local-testing.local`. With the local stack already running and Supabase CLI on PATH, `npm run local:schema` applies both migration phases. Set `SCHEMA_REPO_DIR` for a non-default schema checkout.

Copy `.env.example` to `.env.local` for Vite and `.dev.vars.example` to `.dev.vars` for Wrangler. Copy the public Worker’s generated `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to the staff Vite file, and its `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `QR_SIGNING_SECRET` to the staff Wrangler file. Keep the staff `SITE_URL` on port 8789 and `VITE_PUBLIC_SITE_URL` on port 8788. Configure the sandbox Stripe key on the local website Worker for price changes. The local Worker bootstraps `admin@example.com` on verified sign-in. Run `npm run dev` and open http://127.0.0.1:8789. Read OTPs from the local inbox at http://127.0.0.1:54324. Run `npm run dev` in the website checkout on port 8788 for sponsor payment links, ticket display, pricing and email delivery.

### Cross-app smoke test

With both local Workers running on ports 8789 and 8788 and `admin@example.com` configured for local bootstrap, run `bunx playwright install chromium` once, then `npm run test:smoke:local` from this checkout. The test requests a real sign-in code, reads it from local Mailpit on port 54324, and verifies it with Supabase Auth on port 54321. It creates a uniquely named sponsor invoice in the staff UI, opens its generated link, checks the public invoice details, and deletes the test invoice through the staff UI. Its slug stays reserved in the local database.

### Hosted smoke checks

Install Chromium with `bunx playwright install chromium`. For each target, use a pre-provisioned staff admin outside its bootstrap list and a fresh Playwright storage state from an OTP sign-in on that staff origin. For example, run `bunx playwright codegen --save-storage=.local-testing/staging-auth.json "$SMOKE_STAGING_STAFF_ORIGIN/sponsors"`, sign in, and close the browser. Store session files under the ignored `.local-testing/` directory. Use the production origin and a separate state file for production.

| Run                             | Required environment variables                                                                                                     | Fixture                                                                                                            |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `npm run test:smoke:staging`    | `SMOKE_STAGING_STAFF_ORIGIN`, `SMOKE_STAGING_PUBLIC_ORIGIN`, `SMOKE_STAGING_STAFF_STATE`                                           | Creates a uniquely slugged **Demo Sponsor Smoke Test** invoice and deletes it in cleanup. The slug stays reserved. |
| `npm run test:smoke:production` | `SMOKE_PRODUCTION_STAFF_ORIGIN`, `SMOKE_PRODUCTION_PUBLIC_ORIGIN`, `SMOKE_PRODUCTION_STAFF_STATE`, `SMOKE_PRODUCTION_FIXTURE_SLUG` | Reads an existing fictional invoice named **Demo Sponsor Smoke Test** with a `demo-smoke-*` slug.                  |

Set the origins to exact HTTPS deployment origins and the state variables to their respective file paths. Each check verifies both Workers’ environment, inspects the link rendered by staff, and reads the matching public page and invoice API. Production uses only reads and does not record a sponsor view. Both commands run separately from CI and the local create/delete test.

## API contracts

The staff Worker serves [its OpenAPI 3.1 document](public/openapi.json) at `/openapi.json`. It covers discount management and sponsor invoice administration, including view history. The Worker validates these payloads with `contracts/http.js`, and the staff UI derives its types from the same schemas. After changing a schema or operation, run `npm run openapi:generate`. The test suite checks that the committed document is current.

With dependencies installed in both sibling app checkouts, run `npm run test:cross-app` to pass a website-issued QR through staff check-in and staff catalog requests through the website pricing handler. The suite also checks that staff and checkout agree on discount code syntax. These checks use mocked database responses. Run `npm run check:rpc` for the private email service binding. CI type-checks the resend caller against the production and staging entry points on the website's `dev` branch. Set the repository variable `PUBLIC_WEBSITE_CONTRACT_REF` to check another ref. If the website repo is private, provide a contents-read token for it in `PUBLIC_WEBSITE_READ_TOKEN`.

## Worker configuration

Before running `npm run build`, set the frontend's `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_APP_ENV` and `VITE_PUBLIC_SITE_URL` for the target environment. Production sponsor links use `https://takeoff-tokyo.com`. The admin Worker's `SITE_URL` is its own origin. Set its Supabase URL and service role key, the same QR signing secret as the public Worker in that environment, and an optional bootstrap list as runtime settings. Keep service keys out of frontend variables.

Price publishes and ticket type edits use the private `TICKET_PRICING` binding. Deploy the website’s `TicketPricing` entry point before deploying the staff Worker. Production and local development bind to the matching website Worker. Staging binds to the website repo’s dedicated `takeoff-tokyo-ticket-pricing-staging` service. The pricing service verifies the environment and staff bearer token, then authorizes the database operation before writing Stripe Products or Prices.

The production config declares the custom domain and a private `TICKET_EMAIL` binding to the public Worker's `TicketEmail` entry point. Deploy that entry point before the admin app. For staging, build with the staging public site URL and `VITE_APP_ENV=staging`, set the staging admin Worker's `SITE_URL` to its HTTPS origin, and use Wrangler's staging environment. Its binding targets the standalone staging email Worker. Deploy that email Worker with the staging schema, sender allowlist and staging public site URL. Resends return after the database queues the job. The email Worker drains the queue and its scheduled retry handles transient failures.

Run `npm test`, `npm run lint`, `npm run build`, `npm run check:worker`, and `npm run test:browser` (Chromium). With local Supabase configured, `npm run test:admin-bootstrap` checks real OTP verification and role persistence.

## Staff access and Crew

For the first production admin, add this server-only setting in **admin Worker → Settings → Variables and Secrets → Production**, then save and deploy:

```dotenv
ADMIN_BOOTSTRAP_EMAILS=ankhasgreens@gmail.com
```

Open `/` and request an email OTP for that address. A listed email can request its first code without an existing staff record or purchase. Only after Supabase verifies the signed-in user's email does the API upsert their admin role into `public.event_staff`. Requesting a code grants no permissions. Additional bootstrap addresses are comma-separated and matched exactly, ignoring case and whitespace. Set the runtime binding on the admin Worker in Cloudflare. Never use a `VITE_*` variable for this list.

The local setup uses `admin@example.com`. The staging bootstrap list defaults to empty. Existing database-assigned staff retain access without being listed. Bootstrap roles persist in the database. To revoke access, remove the email from the bootstrap list **and** remove its event staff row. While listed, a verified account can regain its admin role through `/api/me` or a request to `/api/admin/*`.

Alternatively, create the staff member's Supabase Auth account and provision roles using privileged SQL, never client-editable user metadata:

```sql
insert into public.event_staff(event_id,user_id,role)
select id, 'REPLACE_WITH_AUTH_USER_UUID'::uuid, 'admin' -- or 'checkin'
from public.events where slug='takeoff-tokyo-2027';
```

Staff sign in at `/`. The staff endpoint `POST /api/auth/request-code` accepts `{email}` or `{email,purpose:"admin"}`. After OTP verification, `GET /api/me` returns `email` and `staffRole` for the bearer session. Check-in staff land on **Check-in** at `/check-in`, and event admins can open it from the admin navigation. Camera access requires HTTPS or a local loopback origin. The scanner posts `{credential}` to the staff Worker’s `POST /api/checkins` with the staff bearer token. The public account page obtains that credential from its own `GET /api/tickets/:id/qr` endpoint. A QR admits once per Tokyo calendar event day. A duplicate scan reports the earlier admission. Ticket holders can transfer a ticket or edit attendee details until its first check-in. Re-entry and offline scanning are unavailable.

From **Admin → Registrations**, choose **Issue new ticket** to issue a complimentary ticket for a catalog type. Manually issued tickets, including Crew tickets, appear as **Not Sent** until the email provider accepts a ticket email for their registered address. The dashboard then shows **Active**. Suspended and revoked tickets retain those statuses. To email tickets, check individual rows or select the current page, then choose **Resend selected emails**. Each selected ticket goes to its registered address. Open any registration to edit the attendee’s name, email, company, role, or ticket type, or choose **Resend ticket email**. Changing the email assigns that ticket to the new address. Changing the address or type clears its questionnaire, invalidates its QR code, and cancels pending transfers. Existing orders and check-ins keep their history.

The dedicated Crew issuance form and its API require an existing verified Supabase Auth account for the recipient. An admin can issue Crew from `/crew` or send `{"name":"Crew member","email":"crew@example.test","requestKey":"<UUID>"}` to `POST /api/admin/crew-tickets`. Reuse the same request key when retrying an issuance. A new key issues another ticket. Crew is free and nontransferable, with the same QR credential and check-in flow as purchased tickets.

## Discount codes

The shared schema defines discount codes in the canonical migrations and usage limits in the website migration phase. Admins manage codes in **Discounts** at `/discounts`. Choose specific ticket types, use the 10/20/30/50% presets or enter a custom percentage (0.01–100, up to two decimal places), and enable or disable the code. Codes accept up to 40 ASCII letters, digits, hyphens and underscores, start with a letter or digit, and are normalized to uppercase. Crew is never eligible. Only one code can be applied per checkout.

New codes require a positive whole-number **Maximum uses** at creation. Each completed order uses the code once, regardless of ticket quantity. Admins see the paid count and limit, and the code shows **Expired** when it reaches the limit. Existing codes retain their original unlimited use. Pending checkouts reserve a use until payment succeeds or Stripe reports expiration or failure. An order that never obtains a payment link releases its reservation after 30 minutes.

Edits affect future orders; existing checkouts preserve their code, percentage, ticket eligibility, and saving snapshots. Invalid, inactive, deleted, or ineligible codes fail checkout rather than silently charging full price. A discount counts as used only after successful payment (including successfully completed free orders). Used codes cannot be deleted; disable them to stop future use. Deleting an unused code hides it and disables new uses, while retaining a tombstone so an already-open Stripe checkout can complete at its captured price. Deleted unused code names can be reused; historical orders remain linked to the original discount record. If a previously opened checkout pays later, that deleted code reappears in the admin usage history and is protected from further deletion.

**View usage emails** shows the original buyer's submitted purchasing email, name, order, payment date, captured percentage, saving, and current payment status. The email is verified when accessing the account after checkout. Ticket transfers do not change this attribution. Failed/pending checkouts do not appear, and webhook retries do not duplicate usage. Email history is admin-only and paginated in batches of 100.

The staff Worker exposes these discount endpoints.

| Endpoint                                     | Purpose                                                                                                                                                 |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/admin/discounts`                   | Admin list with selected ticket types and successful usage counts.                                                                                      |
| `POST /api/admin/discounts`                  | Create with `{"code":"DEMO","percentage":15,"tickets":["startup"],"active":true,"maxUses":25}`. The positive integer `maxUses` is required at creation. |
| `PATCH /api/admin/discounts/:id`             | Update with `{"code":"DEMO","percentage":20,"tickets":["startup"],"active":true}`. Omit the create-only `maxUses` field.                                |
| `DELETE /api/admin/discounts/:id`            | Admin delete; returns conflict if already used.                                                                                                         |
| `GET /api/admin/discounts/:id/uses?offset=0` | Admin-only successful purchasing-email history.                                                                                                         |

## Registrations and ticket catalog

Administrators enter `/` and land on Registrations. Navigation includes Registrations, Crew, Tickets & prices, Discounts, Sponsor Invoice, and Check-in. Tickets & prices supports public-type creation, renaming, purchase availability, Stripe-backed JPY price changes, global sales controls, deletion of unused types, restoration, and price history.

`GET /api/admin/tickets/:id` returns a registration's details. The list at `GET /api/admin/tickets` supports `q`, `type`, `status`, `payment`, `day`, `checkin=yes|no`, and `offset`. Its response includes `tickets` and `hasMore`. Both routes require event admin authorization. The UI keeps search text in browser history state and sends it as `q` to the API. A check-in filter requires an event day (`2027-03-17` or `2027-03-18`).

| Registration action          | Staff endpoint                       | Request                                                                                                                                 |
| ---------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Issue a complimentary ticket | `POST /api/admin/tickets`            | `name`, `email`, ticket type code in `type`, and a UUID `requestKey`. Optional `company` and `role`.                                    |
| Edit the registration        | `PATCH /api/admin/tickets/:id`       | The same attendee fields, with `previousEmail` and the last read attendee timestamp in `previousUpdate` (null for an unfilled profile). |
| Resend one ticket email      | `POST /api/admin/tickets/:id/resend` | `{requestKey}`. Returns HTTP 202 when queued.                                                                                           |
| Resend selected emails       | `POST /api/admin/tickets/resend`     | `{ids,requestKey}` with 1–100 ticket IDs. Returns HTTP 202 when queued.                                                                 |
| Revoke admission             | `POST /api/admin/tickets/:id/revoke` | Requires event admin access.                                                                                                            |

### Admin ticket catalog API

All routes below require a verified event admin. Check-in staff and ordinary holders cannot mutate the catalog.

| Endpoint                                   | Body / behavior                                                                                                                              |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/admin/ticket-types`              | Includes deleted types, paid-order counts and price history.                                                                                 |
| `POST /api/admin/ticket-types`             | `{code,label,requestKey:<UUID>}`; creates a paused public type.                                                                              |
| `PATCH /api/admin/ticket-types/:id`        | `{label,publicPurchase:<boolean>}`; enabling requires a current price.                                                                       |
| `POST /api/admin/ticket-types/:id/prices`  | `{amount:<whole yen>,requestKey:<UUID>}` publishes a new current Stripe price (¥50–¥99,999,999). Retry identical requests with the same key. |
| `DELETE /api/admin/ticket-types/:id`       | Deletes only types with no successful purchase history.                                                                                      |
| `POST /api/admin/ticket-types/:id/restore` | Restores a deleted type paused; set its price before enabling it.                                                                            |
| `PATCH /api/admin/ticket-sales`            | `{enabled:<boolean>}`; controls event-wide sales.                                                                                            |

New types start paused. Staff can select them in registration filters and associate them with discounts. After a type has a current price and public purchase is enabled, the website includes it in the public catalog. Opening event-wide sales enables checkout. They collect the standard attendee information; Startup/Investor retain their specialized questionnaires. Concurrent price edits use a database comparison to prevent one admin silently overwriting another. A conflicting request must be restarted with a fresh UUID. Stripe products are separated by environment and ticket type, preserving discount eligibility even when local/staging share a sandbox. Products and historical prices remain active at Stripe so pending sessions keep working; the database controls public availability.

### Sponsor invoices

Event admins can open **Sponsor Invoice** at `/sponsors` to create a sponsorship package, copy its `/thanks-<slug>` payment link, review view counts and approximate location logs, and edit or delete pending invoices when checkout is unlocked. Packages support JPY, USD and EUR, optional internal contact email, and up to 30 perks. Enter whole yen for JPY and major units for USD/EUR (for example, `125.50`). Invoice minimums are ¥50 JPY, $0.50 USD, and €0.50 EUR. Stripe can require a higher equivalent amount for currency conversion. APIs store integer minor units. Contact emails and view logs are admin-only. Payment-link slugs become immutable on creation and remain reserved after deletion. The migration preserves current slugs. Earlier slug changes have no historical mapping in the database. An open checkout reserves the invoice for up to 31 minutes. Once the countdown ends, a linked checkout must be confirmed expired and unpaid at Stripe before the website can replace it. Processing payments keep the invoice locked until their outcome is known. The public page and Stripe Checkout use Takeoff Tokyo 2027 branding. Sponsorship payments do not issue attendee tickets.
