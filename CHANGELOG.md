# Changelog

All notable changes to the Punctual engine. The format loosely follows
[Keep a Changelog](https://keepachangelog.com); pre-1.0, minor versions may
still change interfaces.

## [Unreleased]

### Added

- **Meeting polls.** Offer several of your free times with one link. Guests
  mark each time yes, if needed or no, confirm their email with a six-digit
  code and need no account. You see the answers, privately mark who must
  attend, and book one time: everyone gets an invitation, nobody sees the
  other guests' addresses. The offered times are held until you book or close
  the poll. Migration 0018.
- **An opening scene for a poll.** Optional: a few lines of your own story
  play above the times in a small isometric studio where agents light up one
  line at a time, then the guest's portrait appears. Upload guests' photos as
  a pile of files named after them. Each guest sees only themselves unless
  you choose to show everyone. No script, about 12 KB; reduced motion gets a
  still picture. Migration 0019.
- **Traffic on the Admin page.** With `CLOUDFLARE_ZONE_ID` and a token
  that can read zone analytics, admins see Cloudflare's own view of the
  last fourteen days — requests per day, top paths, countries, user agents,
  crawlers and all — next to the people-only numbers on Insights.
- **Morning digest.** Opt in under Settings → Morning digest and pick an
  hour: one email, in your timezone, listing today's confirmed meetings
  with their times, guests and co-hosts, each linked to its booking.
  Nothing is sent on a day with no meetings. Migration 0017.
- **Slack and Telegram notifications.** A host, and a team's admins, can
  add a Slack incoming webhook or a Telegram bot + chat to be told about
  new bookings, reschedules, cancellations and host changes — in Settings
  for your own bookings, on the team's card for the team's. The
  destination is stored encrypted and never shown again; a "Send a test"
  button checks it. Delivered through the queue beside webhooks.
  Migration 0016.
- **Insights.** A booking funnel in the dashboard: page views, visitors
  who picked a time, bookings, conversion, reschedules and cancellations —
  per event type, per day, and by referring site or `utm_source` — for 7,
  30 or 90 days; a host sees their own and their teams' event types, an
  admin the whole instance. Bookings are counted from the database; views
  are recorded on Workers Analytics Engine (free; crawlers left out) and
  read back with an optional `INSIGHTS_API_TOKEN`.

### Fixed

- Removing the host who organized a joint meeting's calendar event, when
  no remaining host writes to that provider, left the departed host on
  the one calendar event and the remaining hosts off it. The event is now
  updated with the booking's current people.
- Crawlers enumerated the confirm step — one URL per slot — by the
  thousand. Slot links now say `rel="nofollow"` and `/robots.txt`
  disallows `/*/confirm`; the booking page itself stays indexable.

### Changed

- **No email to an address that cannot sign in.** With sign-ups closed
  or an allowlist, the sign-in form used to email any address it was
  given — a link that dead-ended on "sign-ups are closed" — which made a
  closed instance a spam relay for whoever fed the form. Such an address
  is now sent nothing; the page answers everyone the same way. The
  instance homepage gained a *Sign in* link in its footer. Both from #9.

### Added

- **`EMAIL_PROVIDER`.** Name the email sender — `cloudflare`, `resend`,
  `brevo` or `console` — instead of having it inferred from which key or
  binding is set. A named provider whose key or binding is missing is
  reported on `/health` (`email_provider_unavailable`), in the boot log and
  on the dashboard, rather than mail quietly going through another sender.
  Suggested by @theoephraim (#7).

### Added

- **Your own front page.** An instance chooses what `/` is: the Punctual
  landing (the default), or an index of the instance — the company logo, a
  title and an intro whose links are live, the company's site and a
  contact address, one featured meeting in the hero, and the booking
  links an admin picks, grouped under each team (with its members' faces)
  and each person (with their title and company). Set on the Admin page
  under *Homepage*. Asked for in #8.

### Fixed

- Rescheduling through the REST API or the MCP server moved a collective
  meeting with the event type's current hosts instead of the booking's own,
  dropping a co-host added after booking or bringing back one removed.
  Dashboard, API and MCP now agree: a booking someone has edited — a
  handoff, a co-host added or removed — moves with the people on it; an
  untouched round robin is re-assigned from the pool at the new time.
- A retried calendar sync could create a second real event on the host's
  calendar when the first attempt died after the provider write. Each
  event's ids are now derived from the booking and connection, so Google
  and Microsoft answer a repeat with the original event.
- Connecting a calendar that was already connected created a second,
  indistinguishable connection. A grant for a connected account now
  refreshes that connection's tokens and keeps its calendar selection;
  Google connections also record the account address from the primary
  calendar, so two accounts on one provider can be told apart.
- MCP: a JSON-RPC request with `id: null` was treated as a notification
  and answered with an empty 202. It is a request; an object or array id
  is now rejected as an invalid request.

### Added

- **Cloudflare Email Service** as a third email provider, through the
  `send_email` binding — no API key to set or rotate. Opt-in: uncomment
  `[[send_email]]` in `wrangler.toml`; a `RESEND_API_KEY` or `BREVO_API_KEY`
  still takes precedence when set. Contributed by @theoephraim (#7).

### Fixed

- A fresh deployment whose Google Cloud project has the Calendar API
  switched off got an empty calendar picker and no explanation, and
  "Reconnect" could not help. The connections page now says what is wrong
  and links the console page that fixes it. Contributed by @theoephraim
  (#6).

### Changed

- **Calendar events say who the meeting is with.** The event on the hosts'
  calendars and in the guest's invitation is now titled "Intro call: Jane
  Doe (Acme) with Serge Bulaev (CCCrafts)", and its description lists every
  participant with title, company, email and role — guest, host, optional
  host — before the guest's answers. The guest's company is their answer to
  a company-like question when the event type asks one, else their work
  email's domain (never a mailbox provider's). Outlook now keeps the line
  breaks.

### Added

- **Company logo.** An admin sets one logo for the whole instance on the
  Admin page — a circle or its own proportions — and it heads every team
  booking page and social card. An event type's own logo still wins;
  personal pages keep the host's photo.

### Changed

- **The team is a suffix, not a header.** A team's name now appears in
  parentheses after the hosts' names — "With one of Alice, Bob or Carol
  (Support Crew)" — and in the page title, with a team-settings switch to
  show it or not. Off, the page carries only the company logo and the card
  says "with us".

### Removed

- **Team logos.** A team is not a brand. The upload and shape controls are
  gone from team settings and the image is no longer shown; the columns
  stay so a downgrade loses nothing.

### Fixed

- Search engines indexed the booking page under every `?date=…&tz=…` day
  link, the embedded copy and the confirm step, each as its own result.
  The booking page now names its bare URL as canonical; the confirm step,
  the embedded copy, guest manage links, sign-in and the dashboard say
  `noindex`; and `/robots.txt` keeps crawlers out of the areas that hold
  nothing for them.

### Added

- **Logo shape.** An event type's or a team's logo can be shown as a
  circle (the square crop in a round mask, as before) or in its own
  proportions, aligned by height — chosen next to the logo, applied on the
  booking page, the dashboard cards and the social card (migration `0014`).
  Uploads now store an uncropped thumbnail alongside the square one; a
  logo uploaded earlier gets it regenerated from the stored original the
  first time it is switched.

### Added

- **A logo per event type**, uploaded from its edit form through the same
  pipeline as the profile photo (5 MB, PNG/JPEG/WebP, square thumbnail).
  It heads the booking page and is the single image on the social card,
  ahead of the host's photo or the team's logo; the dashboard card shows a
  thumb; the REST event-type JSON exposes it read-only as `logoUrl`.
- **Team settings** for a team's admins on the Teams page: rename, change
  the URL slug (same rules and shared namespace as a user's, claim moved
  atomically), and upload or remove the team logo — the logo that heads
  the team's booking pages and social cards.

### Added

- Webhook event `booking.hosts_changed`: fired when a co-host is added to
  or removed from a team booking from the dashboard, to every attending
  host's subscriptions and to the removed host's. The payload carries the
  booking as usual plus `hostsAdded` and `hostsRemoved`.

### Added

- **Hosts editor**: reorder hosts with ▲/▼ (no JavaScript), select all or
  none, a live "Guests will see" line built from the booking page's own
  wording, each host's schedule summarised beside the select, round-robin
  shares as percentages, and a preview link to the booking page.

Dashboard usability pass — every screen reviewed on desktop, dark and a
390px phone, with the empty first-run state and validation errors.

### Added

- **Change a booking's hosts after it is booked.** A host of a team booking,
  or anyone who manages the team, can add a team member to it or take a
  host off it. The newcomer's calendar locks are claimed in the same write
  as the host list, so a clash with a meeting they already have refuses
  the change; the provider events get the new attendee list, and a host
  added on a provider that had no event yet gets one. The hosts who came
  or went are emailed; the guest, whose meeting has not moved, is not.
- **Bookings in the dashboard.** A Bookings page — upcoming, past,
  cancelled — listing every meeting the signed-in host attends, and a page
  per booking: the time in the host's and the guest's zones, the location
  or meeting link, the guest's answers, every participant (required or
  optional, attending or not) and whether the meeting is on a calendar yet.
  Hosts reschedule from a two-week picker or cancel with an optional note
  to the guest, with the same effects as the guest's own link; a team
  booking also offers add-a-co-host and remove forms. The home page's
  Upcoming rows link to these pages.
- **Cancellation emails quote a host's note** — "Alice cancelled … and
  wrote: …" — attributed to the host who cancelled, not to every host.
- **A first-run checklist** on an empty dashboard: add your name, connect
  a calendar, check your hours (naming the zone they are read in), create
  an event type — with done marks, until the first event type exists.
- **Timezone from the sign-in form.** The login page sends the browser's
  zone (empty without JavaScript); a new account's default schedule and
  profile zone use it instead of UTC. While a default schedule is still
  UTC, the Availability page says so and links to the editor.
- **Remove a range** in the weekly-hours editor with a button, on the same
  no-JS round trip as adding one; one row per day on desktop.
- **A confirm page before revoking an API key**, for the no-JS path, plus
  a confirm dialog when scripts run.

### Changed

- The event-type form is grouped into Basics · Who hosts · When and how
  long · Where · Questions; the slug help previews the real address (the
  team's for a team event type); the slug may be left blank; the
  scheduling and location-details controls hide when they do not apply,
  with CSS alone; errors sit directly under their field with a summary at
  the top and focus on the first; the custom-questions box shows an
  example and names the line that failed to parse.
- Home cards are about half as tall: actions in the header, the link row
  smaller, no decorative dot.
- The Hosts block and the team members table work on a phone (stacked
  rows; a scrolling table); "Only admin" became a footnote; the signed-in
  member is marked "(you)"; roles are badges.
- A taken team slug says who holds it; a reserved one says it is
  Punctual's; the error sits under the field.
- On-behalf availability pages carry a persistent "Managing Bob Chen ·
  Support Crew" strip; "set up by" is a neutral badge, not the green
  Default one.
- Settings: Name is required, the signed-in address is shown, the slug
  caution is a warning rather than a danger box, with a "View your
  booking page" link; the page title sits above the cards, as on
  Calendars and API keys. Admin likewise.
- API key scopes are two checkboxes (read, write) instead of free text;
  the revealed key never clips; a Bearer hint links to the API docs.
- Calendars: the empty-provider copy tells a host who can fix it; a
  needs-reconnect card offers only Reconnect and Disconnect; Disconnect is
  a ghost button; status badges use the status tokens and a dot.
- Login carries the wordmark and, when sign-ups are open, says the link
  also creates an account.
- The mobile header is one row plus a horizontally scrolling nav with
  44px targets; a blank profile name shows a one-line nudge on every page.
- Native checkboxes and radios are brand green; the initials avatar uses
  the badge pairing; status notices are neutral, not success-styled.

## [0.3.0] — 2026-09-02

Host groups: a team event type now names its hosts. Team roles that mean
something, an explicit host set with required and optional hosts and a
per-host schedule, a booking page that says who the guest will meet, one
calendar invite per provider with every host on it, the same over the
REST API and MCP, and social cards with faces. Every change went through
the dual-model review this repo runs; the findings are folded in.

### Added

- **Team roles mean something** (migration `0010`). A team's admins manage
  its members and roles, own its event types, and can set up or edit any
  member's availability schedules on their behalf — from a per-member
  availability page under the team. A plain member hosts the team's
  meetings, sees its event types read-only, and keeps full control of their
  own schedules, including ones an admin created, which are badged with who
  set them up. The instance admin manages every team. Guards live in the
  database, not the request handler: a team's last admin can be neither
  demoted nor removed, in the same single-statement style as the instance's
  last-admin guard. Existing teams keep their creator as admin; a team that
  somehow had no admin gets its earliest member promoted by the migration.
- **Explicit hosts per team event type** (migration `0011`, table
  `event_type_hosts`). A team event type can name a subset of the team as
  its hosts, in order, each with their own schedule for this event type
  and, for round-robin, their own weight. Collective hosts are *required*
  or *optional*: slots are the intersection of the required hosts' free
  time, and an optional host joins a booking when free and is left out when
  not — the booking records who actually attends, and only they are locked.
  No rows means what it always meant: every member, required, on their
  default schedules. Both references are guarded inside the write (host
  must be on the team, schedule must be the host's), the set is replaced
  atomically or not at all, and a required host of an active event type
  cannot be removed from the team until they are taken off it. The three
  private copies of "who hosts this" in the booking page, the dashboard and
  the API are now one resolver. The dashboard and API surfaces for editing
  the set follow in their own changes.
- **Hosts block on a team event type's edit page.** A team admin ticks who
  hosts it, marks each collective host required or optional (or gives a
  round-robin host a per-event weight), and picks which of that member's
  schedules the event type draws from — by name, with a link to set a new
  one up on the member's behalf. Left at its defaults the list stays
  implicit and new members keep joining automatically; touched, it becomes
  the event type's own list. A newly added host gets an email saying which
  of their schedules the slots will use and where to change it; creating a
  team event type lands on its edit page and tells every other member.
- **"Team events" on the Availability page**: each team event type a host
  is on, with a select of their own schedules for it — the host's side of
  the same setting, changeable at any time.
- **The booking page says who the guest will meet.** A team-owned page is
  headed by the team's name and logo instead of one representative member,
  and a hosts row under the header names the hosts with their avatars:
  collective "You'll meet Alice, Bob and Carol", round robin "With one of
  Alice, Bob or Carol" — never a specific person, since the host is picked
  at commit. More than four collapses to three and a CSS-only "and N more".
  The confirmation screen names the people who actually attend: the
  round-robin pick, or the required hosts plus the optional ones that were
  free.
- **One calendar event per booking per provider** (ADR-0011). A team
  booking used to be written once per host connection, each event listing
  only that host and the guest, so co-hosts never saw each other. Now the
  first host with a connected calendar on each provider organizes that
  provider's one event and every host on the provider is an attendee of
  it, optional hosts flagged optional (Google `optional`, Graph `type:
  optional`). A host's second account on the same provider is invited by
  its own address; a host with no calendar is listed on the first event by
  address (which lands only for an account on that provider — every host
  gets Punctual's own confirmation with the `.ics` regardless). Cancel
  walks the stored event ids, so bookings written in the old shape keep
  cancelling.
- **REST and MCP know about hosts.** Every event-type response carries
  `ownerTeamId` and `hosts[]` (`userId`, `name`, `required`, `weight`,
  `scheduleId`). `POST /event-types` creates a team event type with
  `ownerTeamId`, `schedulingType` and `hosts[]` for a team admin's key;
  `PATCH` replaces `hosts[]` atomically; `PATCH /event-types/:id/hosts/:userId`
  sets one host's per-event schedule — the host's own key, or a team
  admin's, and a 403 that names who can otherwise. Team admins manage a
  member's schedules over the API too: `GET`/`POST
  /teams/:id/members/:userId/schedules` and `PATCH …/:sid`, created rows
  badged with `createdBy`. MCP `list_event_types` names each team event
  type's hosts and whether they are required; `create_booking` reports who
  actually attends.
- **The social card shows who the meeting is with.** A personal booking
  page's OG image carries the host's photo (or their initial on the brand
  green); a team page's carries up to three hosts as a stack and a "+N"
  disc, named for collective ("with Alice, Bob and Carol") and by team for
  round robin ("with the Support team"). Thumbnails are re-encoded from
  WebP to PNG for the renderer; the cache key carries host ids and avatar
  keys, so a new photo or a changed host list is a new card.
- REST: `PATCH`/`DELETE /event-types/:id` on a team-owned event type now
  require a team admin's key (403 otherwise); reading and listing are
  unchanged for every member.

## [0.2.0] — 2026-08-24

Named availability schedules, a redesigned weekly-hours editor, a CLI
installer, and a body of race-condition and booking-page fixes — most found
by the dual-model review process this repo runs on every change.

### Added

- **Named availability schedules** (migration `0007`): a host can keep
  several schedules ("Working hours", "Evenings") and assign one per event
  type; unassigned event types follow the default. Guarded at the database,
  not in application code: one default per user via a partial unique index,
  delete blocked while an event type still points at a schedule, and the
  event-type ↔ schedule link written with a scalar-subquery guard so a
  concurrent schedule delete cannot leave a dangling reference.
- **Redesigned weekly-hours editor**: per-day toggle switches and native
  time inputs with one or more ranges per day (lunch-break splits), a
  no-JavaScript "+ Add range" round trip, and a CSS-only show/hide — the
  whole editor works with scripts disabled. In-progress typing survives
  validation errors and add-range round trips instead of reverting.
- **`punctual-sh` CLI** (`cli/`, published to npm; installs a `punctual`
  binary): `punctual init` runs the whole self-host quick start — creates
  the D1/KV/R2/Queues resources, writes their ids into `wrangler.toml`,
  generates secrets, migrates and deploys, idempotently and resumably —
  and refuses to adopt or overwrite any resource it did not create, in any
  Cloudflare account, by design. `punctual slots` prints live availability
  from a running instance. Terminal identity per the brand: the wordmark's
  green colon, shape-distinct status glyphs, no color when piped or under
  `NO_COLOR`.
- Booking page defaults to today's slots on first load instead of "Pick a
  day", and the calendar highlights the selected day (and moves the
  highlight when the guest switches days).
- New accounts are bookable from creation: a default schedule is
  provisioned at signup and backfilled on login for accounts that predate
  it — previously a new host had no availability until they saved the form
  once.
- Optional GA4 analytics, scoped strictly to the marketing/docs pages.

### Fixed

- **Cross-table slug race** (migration `0008`): user signup and team
  creation share one slug namespace but arbitrated it in application code;
  two concurrent requests could claim the same slug. A `slug_claims` table
  now makes the database the arbiter, written in the same atomic batch as
  the row that claims the name.
- A family of agenda-question edge cases: duplicated question when a
  host's custom wording matches the builtin, legacy answers hidden after a
  same-labeled replacement, stale-form loss of answers when a host edits
  mid-fill, and a blank direct answer shadowing a filled older one.
- Calendar month clamping no longer hides the last bookable day from
  guests far behind the host's timezone, and the day panel can no longer
  render for a month the calendar isn't showing.
- Email templates: rendered and verified in real clients; fixed a broken
  avatar-alt fallback, a raw IANA timezone id in the footer, and spacing
  between the secondary action and the footer rule.
- The public-page footer wordmark links to punctual.sh (new tab) rather
  than the deployment's own homepage, and no longer inherits a
  deployment's custom brand name.
- Flaky wall-clock tests (rate limiter, "defaults to today") made
  deterministic by measuring elapsed time instead of assuming it.

## [0.1.1] — 2026-08-19

Release-readiness fixes found while checking 0.1.0 against its own claims —
no behavior change for a deployed instance.

- README quoted a stale test count (454); the suite is at 525.
- `schema.ts`, the Drizzle mirror of the D1 schema, was silently missing
  migration 0006 (`users.role`, `instance_settings`). No functional impact —
  every repository queries D1 with raw SQL, nothing reads through Drizzle's
  schema object at runtime — but it's checked into the repo as the schema's
  own documentation and was quietly wrong.
- Opt-in telemetry pinged `telemetry.punctual.io`, a domain this project
  does not own (`.sh` is canonical — ADR-0008); a stray doc-comment example
  in `ports.ts` had the same stale domain. Neither is reachable behind the
  scenes yet, so this was a silent no-op either way, not a live leak — fixed
  before it could become one.

## [0.1.0] — 2026-08-19

The first release: a complete single-team scheduler on Cloudflare Workers,
from an empty repo to a deployed product in six days. Everything below ships
under MIT with no seat limits and no gated features — see the pledge in the
README.

### Scheduling core

- Slot engine with explicit DST rules (spring-forward clamps, fall-back
  takes the first occurrence), tested across Kyiv, New York, Lord Howe,
  Chatham, Kolkata and the southern hemisphere.
- Double-booking made impossible at the storage layer: one `slot_locks` row
  per five-minute bucket per host, primary key `(host_user_id,
  bucket_start)`, written in the same D1 batch as the booking. Verified
  against production D1; guarded by standing race-condition tests.
- Event types with buffers, notice windows, horizons, daily caps, slot
  intervals and custom questions; a built-in optional "What would you like
  to discuss?" question flows to the calendar event and both confirmation
  emails, and a host's own `Agenda |` question line replaces it.
- Teams with round-robin (weighted, last-assigned tie-break) and collective
  scheduling.
- Availability schedules with weekly windows and date overrides, all UTC
  internally; per-day caps respect each host's own timezone.

### Calendar sync

- Google Calendar and Microsoft 365 connectors using the deployment's own
  OAuth apps; busy-time reads widened to cover buffers, "working elsewhere"
  correctly read as free, reschedules can never lose to their own stale
  calendar entry.
- OAuth tokens encrypted at rest (AES-GCM, versioned keys, AAD binding
  ciphertext to its row); identity and calendar flows use separate redirect
  URIs so an authorization code for one can never be exchanged against the
  other.

### Booking surface

- Booking pages rendered and streamed from the edge (TTFB roughly halved by
  collapsing round trips), with a real timezone picker, host identity block
  (photo, name, position, company with an optional link), live month/day
  views, and a rate limit on public GETs.
- Guest manage links: signed, single-purpose, rotating on reschedule;
  reschedule and cancel notify both parties, including the new host on a
  round-robin reassignment.
- Transactional email (Resend or Brevo) with `.ics` invites, 24 h and 1 h
  reminders, recipient-timezone rendering, and copy that only claims an
  invite is attached when one actually is.
- Embed widget with correct iframe resizing across the whole multi-step
  flow; dynamic per-booking-page Open Graph cards rendered at the edge and
  cached in KV.

### Dashboard

- Magic-link and Google/Microsoft sign-in behind one account model, with no
  account-existence oracle in either the response bytes or the timing.
- Event types, availability, calendar connections and selection, API keys,
  bookings with host-side reschedule/cancel.
- Profile: photo upload (R2-backed, resized server-side at upload time,
  originals never served — only re-encoded metadata-free thumbnails), name,
  position, company and company link, booking-page slug changes with
  collision safety.
- Admin: the first user of a fresh instance bootstraps as admin; admins
  manage users (grant/revoke admin with an atomic last-admin guard) and the
  sign-up policy — open, closed, or an allowlist of emails and domains —
  from the dashboard, with the `SIGNUPS` variable available to pin it from
  configuration instead.

### API and agents

- REST API covering event types, availability, slots, bookings and webhooks,
  authenticated by scoped API keys, with idempotency keys arbitrated by the
  database.
- HMAC-signed webhooks that report a cancelled booking as cancelled.
- A built-in MCP server exposing scheduling as tools an AI agent can call,
  scoped to exactly the calling key's authority.

### Security hardening along the way

Found by adversarial dual-model review before each merge, fixed before
release: an EXIF-leaking avatar route (originals are no longer reachable), a
timing oracle in the closed-signups path, a whitespace-padding bypass of the
answer length cap that could overflow queued emails, an image decompression
bomb ahead of the resizer, header injection via guest names, and concurrent
admin demotions racing to a zero-admin lockout.

### Docs and self-hosting

- A self-hosting guide from zero to a booking link on Cloudflare's free
  tier, served both in the repo and on the deployment's own `/docs` pages,
  including a "make it yours" walkthrough (profile, sign-up policy,
  operator naming, landing demo embed).
- Brand assets, self-hosted fonts with a stable first paint, light and dark
  themes, and a semantic design-token layer for the product UI.

[Unreleased]: https://github.com/CCCrafts/punctual/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/CCCrafts/punctual/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/CCCrafts/punctual/releases/tag/v0.1.0
