/**
 * Poll pages: the one a guest votes on, and the host's three.
 *
 * The guest page shows no other guest: no names, no counts, no tiers. Every
 * form works without script; the one script only corrects the time zone.
 */

import type { DashboardChrome } from './dashboard.js'
import { copyButton, csrfField, dashboardShell } from './dashboard.js'
import { avatarHtml, escapeHtml, locationLabel, shellFoot, shellHead, timezoneOptionsHtml } from './booking.js'
import type { EventType, Slot, User } from '../../core/domain/types.js'
import type { Poll, PollParticipant, PollResponse, RankedOption } from '../../core/domain/polls.js'
import { MAX_POLL_OPTIONS } from '../../core/domain/polls.js'
import { formatInZone, localDateString, offsetLabel } from '../../core/time/zone.js'

const dayLabel = (t: number, tz: string) => formatInZone(t, tz, { weekday: 'long', month: 'long', day: 'numeric' })
const shortDay = (t: number, tz: string) => formatInZone(t, tz, { weekday: 'short', month: 'short', day: 'numeric' })
const clock = (t: number, tz: string) => formatInZone(t, tz, { hour: 'numeric', minute: '2-digit' })

function byDay(starts: number[], tz: string): number[][] {
  const days = new Map<string, number[]>()
  for (const t of starts) {
    const key = localDateString(t, tz)
    days.set(key, [...(days.get(key) ?? []), t])
  }
  return [...days.values()]
}

// ---------------------------------------------------------------------------
// Guest
// ---------------------------------------------------------------------------

export interface PollPageData {
  brandName: string
  baseUrl: string
  poll: Poll
  host: User
  eventType: EventType
  tz: string
  /** The zone came from the network, not from the guest: the script may correct it. */
  tzGuessed: boolean
  /** Verified address, when this browser has one. */
  email?: string
  response?: PollResponse & { answeredAt?: number | null }
  error?: string
  saved?: boolean
  bookedStart?: number
}

function pollHead(d: PollPageData): string {
  const { host, poll } = d
  const name = host.name || host.slug
  const base = d.baseUrl.replace(/\/$/, '')
  return (
    shellHead({
      title: poll.title,
      description: `${name} is finding a time that works for everyone. Mark the times that suit you.`,
      brandName: d.brandName,
      og: { url: `${base}/p/${poll.id}`, image: `${base}/og/default.png` },
    }) +
    `<div class="pu-gp"><header class="pu-gp-head">
  <div class="pu-gp-host">${avatarHtml({ key: host.avatarKey, name, size: 44 })}<p><strong>${escapeHtml(name)}</strong>${
    host.company ? ` · ${escapeHtml(host.company)}` : ''
  }<br><span>is finding a time for</span></p></div>
  <h1>${escapeHtml(poll.title)}</h1>
  ${poll.message ? `<p class="pu-gp-msg">${escapeHtml(poll.message)}</p>` : ''}
  <p class="pu-gp-facts"><span>${d.eventType.durationMinutes} min</span>${poll.places.length === 0 ? `<span>${escapeHtml(locationLabel(d.eventType))}</span>` : ''}</p>
</header>`
  )
}

const pollFoot = (d: PollPageData) => '</div>' + shellFoot(true, false, d.host.company)

export function pollPage(d: PollPageData): string {
  const { poll, tz } = d
  if (poll.status !== 'open' && poll.status !== 'booking') {
    const when = d.bookedStart
      ? `<p class="pu-gp-set-label">The meeting is set</p><p class="pu-gp-set">${escapeHtml(dayLabel(d.bookedStart, tz))}<br>${escapeHtml(clock(d.bookedStart, tz))}</p><p class="pu-muted">${escapeHtml(tz.replace(/_/g, ' '))} time. The invitation is in your email.</p>`
      : '<p>This poll is closed.</p>'
    return pollHead(d) + `<section class="pu-card pu-gp-card">${when}</section>` + pollFoot(d)
  }
  const answer = (t: number) => d.response?.answers[String(t)]
  const minutes = d.eventType.durationMinutes
  const row = (t: number) => {
    const opt = (value: string, label: string, on: boolean) =>
      `<label class="pu-vote-${value}"><input type="radio" name="t_${t}" value="${value}"${on ? ' checked' : ''}><span>${label}</span></label>`
    // No answer reads as "no", so nothing starts selected: a guest sees
    // exactly what they chose, and a page with no clicks says so.
    return `<fieldset class="pu-gp-time">
  <legend class="pu-sr">${escapeHtml(dayLabel(t, tz))}, ${escapeHtml(clock(t, tz))}</legend>
  <p class="pu-gp-clock" aria-hidden="true"><strong>${escapeHtml(clock(t, tz))}</strong><span>to ${escapeHtml(clock(t + minutes * 60_000, tz))}</span></p>
  <span class="pu-vote">${opt('yes', 'Yes', answer(t) === 'yes')}${opt('maybe', 'If needed', answer(t) === 'maybe')}${opt('no', 'No', d.response?.answeredAt != null && !answer(t))}</span>
</fieldset>`
  }
  const places =
    poll.places.length > 0
      ? `<section class="pu-card pu-gp-card"><h2>Where would you like to meet?</h2>
${poll.places.map((p) => `<label class="pu-check"><input type="checkbox" name="place" value="${escapeHtml(p)}"${d.response?.places.includes(p) ? ' checked' : ''}> ${escapeHtml(p)}</label>`).join('\n')}</section>`
      : ''
  const who = d.email
    ? `<p class="pu-gp-as">Answering as <strong>${escapeHtml(d.email)}</strong></p><input type="hidden" name="email" value="${escapeHtml(d.email)}">`
    : `<label for="email">Your email</label><input id="email" name="email" type="email" autocomplete="email" required maxlength="254">
  <p class="pu-gp-small">We send a six-digit code to check it is you. No account needed.</p>`
  return (
    pollHead(d) +
    (d.saved ? '<p class="pu-gp-saved" role="status"><strong>Saved, thank you.</strong> You will get an invitation when the time is chosen. You can change your answers here until then.</p>' : '') +
    (d.error ? `<p class="pu-err" role="alert">${escapeHtml(d.error)}</p>` : '') +
    `<form class="pu-gp-tz" method="get" action="/p/${poll.id}"><label for="pu-tz">Times in</label>
  <select id="pu-tz" name="tz" onchange="this.form.submit()">${timezoneOptionsHtml(tz)}</select>
  <noscript><button class="pu-btn pu-btn-ghost" type="submit">Set</button></noscript></form>
<form method="post" action="/p/${poll.id}">
  <input type="hidden" name="tz" value="${escapeHtml(tz)}">
  <p class="pu-gp-small">Mark every time that could work. Anything you leave counts as no.</p>
  ${byDay(poll.options, tz).map((day) => `<h2 class="pu-gp-day">${escapeHtml(dayLabel(day[0]!, tz))}</h2>${day.map(row).join('\n')}`).join('\n')}
  ${places}
  <section class="pu-card pu-gp-card">
  <label for="name" style="margin-top:0">Your name</label><input id="name" name="name" autocomplete="name" required maxlength="100" value="${escapeHtml(d.response?.name ?? '')}">
  ${who}
  <label for="note">Anything to add? <span class="pu-gp-opt">optional</span></label><textarea id="note" name="note" maxlength="500" rows="2">${escapeHtml(d.response?.note ?? '')}</textarea>
  <button class="pu-btn pu-gp-save" type="submit">${d.response?.answeredAt ? 'Update my times' : 'Save my times'}</button>
  </section>
</form>` +
    (d.tzGuessed
      ? `<script>try{var z=Intl.DateTimeFormat().resolvedOptions().timeZone;if(z&&z!==${JSON.stringify(tz)}&&!/[?&]tz=/.test(location.search))location.replace(location.pathname+'?tz='+encodeURIComponent(z))}catch(e){}</script>`
      : '') +
    pollFoot(d)
  )
}

/** The answers travel in the form, so nothing is stored for an address nobody has proven. */
export function pollCodePage(d: PollPageData & { email: string; response: PollResponse }): string {
  const r = d.response
  const hidden = (name: string, value: string) => `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`
  return (
    pollHead(d) +
    `<section class="pu-card pu-gp-card"><h2 style="margin-top:0">Check your email</h2>
<p>We sent a six-digit code to <strong>${escapeHtml(d.email)}</strong>. Enter it to save your times.</p>
<form method="post" action="/p/${d.poll.id}">
  ${hidden('email', d.email)}${hidden('tz', r.tz)}${hidden('name', r.name)}${hidden('note', r.note)}
  ${Object.entries(r.answers).map(([t, v]) => hidden(`t_${t}`, v)).join('')}${r.places.map((p) => hidden('place', p)).join('')}
  <label for="code">Code</label>
  <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required autofocus style="max-width:12rem;font-family:var(--pu-font-mono);font-size:1.25rem">
  ${d.error ? `<p class="pu-err" role="alert">${escapeHtml(d.error)}</p>` : ''}
  <p style="margin-top:1.25rem"><button class="pu-btn" type="submit">Confirm</button></p>
</form>
<p class="pu-muted" style="font-size:.8125rem">Nothing there? Look in spam, or go back and check the address.</p></section>` +
    pollFoot(d)
  )
}

// ---------------------------------------------------------------------------
// Host
// ---------------------------------------------------------------------------

export function pollsPage(d: DashboardChrome & { polls: Poll[] }): string {
  const label = { open: 'Open', booking: 'Booking', booked: 'Booked', closed: 'Closed' }
  return (
    dashboardShell.top(d, 'Polls', 'polls') +
    `<h1>Polls</h1>
<p class="pu-muted">Offer several times, let everyone mark what suits them, then pick one.</p>
<p><a class="pu-btn" href="/dashboard/polls/new">New poll</a></p>
${
  d.polls.length === 0
    ? ''
    : `<section class="pu-card"><table class="pu-dash-table" style="min-width:0"><tbody>${d.polls
        .map((p) => `<tr><td><a href="/dashboard/polls/${p.id}">${escapeHtml(p.title)}</a></td><td>${p.options.length} times</td><td>${label[p.status]}</td></tr>`)
        .join('')}</tbody></table></section>`
}` +
    dashboardShell.bottom(d.brandName)
  )
}

export interface NewPollData extends DashboardChrome {
  eventTypes: EventType[]
  eventType?: EventType
  from: string
  to: string
  slots?: Slot[]
  draft?: { title: string; message: string; places: string; invitees: string; starts: number[] }
  error?: string
}

export function newPollPage(d: NewPollData): string {
  const tz = d.user.tz
  const v = d.draft ?? { title: '', message: '', places: '', invitees: '', starts: [] }
  const picker =
    d.eventTypes.length === 0
      ? '<p>Create a personal event type first. The poll takes its length and location from it.</p>'
      : `<form method="get" action="/dashboard/polls/new" class="pu-card">
  <label for="et" style="margin-top:0">Meeting length and location</label>
  <select id="et" name="et">${d.eventTypes.map((e) => `<option value="${escapeHtml(e.id)}"${e.id === d.eventType?.id ? ' selected' : ''}>${escapeHtml(e.title)}: ${e.durationMinutes} min, ${escapeHtml(locationLabel(e))}</option>`).join('')}</select>
  <div style="display:flex;gap:1rem;flex-wrap:wrap"><div><label for="from">From</label><input id="from" type="date" name="from" value="${d.from}" required></div>
  <div><label for="to">To</label><input id="to" type="date" name="to" value="${d.to}" required></div></div>
  <p style="margin:1rem 0 0"><button class="pu-btn pu-btn-ghost" type="submit">Show my free times</button></p></form>`
  const form =
    d.eventType && d.slots
      ? d.slots.length === 0
        ? '<p class="pu-notice">No free times on these days. Try other dates, or check your availability.</p>'
        : `<form method="post" action="/dashboard/polls" class="pu-card" style="margin-top:1.25rem">
  ${csrfField(d.csrf)}<input type="hidden" name="et" value="${escapeHtml(d.eventType.id)}"><input type="hidden" name="from" value="${d.from}"><input type="hidden" name="to" value="${d.to}">
  <h2 style="margin-top:0">Which times can you do?</h2>
  <p class="pu-muted">Your time zone: ${escapeHtml(tz.replace(/_/g, ' '))} (${escapeHtml(offsetLabel(d.slots[0]!.start, tz))}). Up to ${MAX_POLL_OPTIONS}. They are held for this poll until you book or close it.</p>
  ${byDay(d.slots.map((s) => s.start), tz)
    .map((day) => `<h3 class="pu-poll-day">${escapeHtml(dayLabel(day[0]!, tz))}</h3><div class="pu-check-grid">${day
      .map((t) => `<label class="pu-check"><input type="checkbox" name="start" value="${t}"${v.starts.includes(t) ? ' checked' : ''}> ${escapeHtml(clock(t, tz))}</label>`)
      .join('')}</div>`)
    .join('')}
  <label for="title">Meeting name, as guests see it</label><input id="title" name="title" required maxlength="120" value="${escapeHtml(v.title)}">
  <label for="message">Message (optional)</label><textarea id="message" name="message" maxlength="1000">${escapeHtml(v.message)}</textarea>
  <label for="places">Places to vote on, one per line (optional)</label><textarea id="places" name="places" placeholder="Video call&#10;In person, Boca Raton">${escapeHtml(v.places)}</textarea>
  <label for="invitees">Who you are inviting, one per line (optional)</label><textarea id="invitees" name="invitees" placeholder="* Anna Smith, anna@example.com&#10;Ben Lee, ben@example.com">${escapeHtml(v.invitees)}</textarea>
  <p class="pu-muted" style="font-size:.8125rem">Put * before anyone the meeting cannot happen without. Guests never see this list. Nothing is sent from here: you share the link yourself.</p>
  <p style="margin-top:1.25rem"><button class="pu-btn" type="submit">Create the link</button></p></form>`
      : ''
  return (
    dashboardShell.top(d, 'New poll', 'polls') +
    `<h1>New poll</h1>${d.error ? `<p class="pu-err" role="alert">${escapeHtml(d.error)}</p>` : ''}${picker}${form}` +
    dashboardShell.bottom(d.brandName)
  )
}

export interface HostPollData extends DashboardChrome {
  baseUrl: string
  poll: Poll
  eventType: EventType | null
  participants: Array<PollParticipant & { link: string }>
  ranked: RankedOption[]
  /** When the poll is booked: the meeting's start, as it stands now. */
  bookedStart?: number
  /** Booked once, but that meeting was cancelled since. */
  bookingGone?: boolean
  error?: string
}

const TIERS = [['required', 'Must attend'], ['normal', 'Normal'], ['optional', 'Optional']] as const

/** A copy control for a value that is not on screen. Clipboard only; nothing happens without script. */
function copyLink(value: string, label: string): string {
  return `<button type="button" class="pu-pl-copy" data-copy="${escapeHtml(value)}" onclick="var b=this,f=function(){window.prompt('Copy this link',b.dataset.copy)};if(!navigator.clipboard){f();return}navigator.clipboard.writeText(b.dataset.copy).then(function(){b.textContent='Copied';setTimeout(function(){b.textContent='${escapeHtml(label)}'},1500)},f)">${escapeHtml(label)}</button>`
}

function initials(p: PollParticipant): string {
  const words = (p.name || p.email).replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean)
  return escapeHtml(((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase() || '?')
}

/**
 * The host's view of one poll: who answered and how, the times as a ranked
 * board, and the booking panel beside it. The time radios live in the
 * board but belong to the booking form, through the form attribute.
 */
export function hostPollPage(d: HostPollData): string {
  const { poll, participants } = d
  const tz = d.user.tz
  const url = `${d.baseUrl.replace(/\/$/, '')}/p/${poll.id}`
  const open = poll.status === 'open' || poll.status === 'booking'
  const answered = participants.filter((p) => p.answeredAt !== null)
  const total = participants.length
  const name = (p: PollParticipant) => escapeHtml(p.name || p.email)
  const minutes = d.eventType?.durationMinutes ?? 60
  const best = answered.length > 0 ? d.ranked[0]!.start : null
  const byStart = new Map(d.ranked.map((r) => [r.start, r]))
  const pct = (n: number) => (total === 0 ? 0 : Math.round((n / total) * 100))

  const status = poll.status === 'booked'
    ? '<span class="pu-badge">Booked</span>'
    : poll.status === 'closed'
      ? '<span class="pu-badge pu-badge-neutral">Closed</span>'
      : '<span class="pu-badge">Collecting answers</span>'
  const facts = [
    `${minutes} min`,
    d.eventType ? escapeHtml(locationLabel(d.eventType)) : null,
    `${poll.options.length} times`,
    `times in ${escapeHtml(tz.replace(/_/g, ' '))}`,
  ].filter(Boolean).join(' · ')

  const row = (t: number) => {
    const r = byStart.get(t)!
    const yes = participants.filter((p) => p.answers[String(t)] === 'yes')
    const maybe = participants.filter((p) => p.answers[String(t)] === 'maybe')
    const chips = [
      ...yes.map((p) => `<span class="pu-pl-chip" title="${name(p)}: yes">${initials(p)}</span>`),
      ...maybe.map((p) => `<span class="pu-pl-chip pu-pl-chip-maybe" title="${name(p)}: if needed">${initials(p)}</span>`),
    ].join('')
    const tags = [
      t === best ? '<span class="pu-pl-tag pu-pl-tag-best">Best</span>' : '',
      answered.length > 0 && r.missingRequired.length > 0
        ? `<span class="pu-pl-tag pu-pl-tag-warn" title="Marked must attend">Without ${r.missingRequired.map(name).join(', ')}</span>`
        : '',
    ].join('')
    const control = open
      ? `<input type="radio" name="start" value="${t}" form="pu-book" required${t === best ? ' checked' : ''} aria-label="${escapeHtml(dayLabel(t, tz))}, ${escapeHtml(clock(t, tz))}">`
      : ''
    return `<label class="pu-pl-opt${t === best ? ' pu-pl-opt-best' : ''}">${control}
  <span class="pu-pl-when"><strong>${escapeHtml(clock(t, tz))}</strong><span>${escapeHtml(clock(t + minutes * 60_000, tz))}</span></span>
  <span class="pu-pl-mid"><span class="pu-pl-bar" aria-hidden="true"><i class="pu-pl-yes" style="width:${pct(yes.length)}%"></i><i class="pu-pl-maybe" style="width:${pct(maybe.length)}%"></i></span>
    <span class="pu-pl-meta"><span>${yes.length} yes${maybe.length ? ` · ${maybe.length} if needed` : ''}</span>${tags}</span></span>
  <span class="pu-pl-chips">${chips}</span>
</label>`
  }

  const board = `<section class="pu-card pu-pl-board" aria-label="Times">
  <h2>Times</h2>
  ${answered.length === 0 ? '<p class="pu-muted pu-pl-hint">No answers yet. Times fill in here as people answer; the best one rises to the top of the booking panel.</p>' : ''}
  ${byDay(poll.options, tz).map((day) => `<h3 class="pu-pl-day">${escapeHtml(dayLabel(day[0]!, tz))}</h3>${day.map(row).join('')}`).join('')}
  ${
    poll.places.length > 0
      ? `<p class="pu-muted pu-pl-hint">Places: ${poll.places.map((pl) => `${escapeHtml(pl)} ${participants.filter((p) => p.places.includes(pl)).length}`).join(' · ')}</p>`
      : ''
  }
</section>`

  const share = open
    ? `<section class="pu-card pu-pl-side">
  <h2>Share</h2>
  <div class="pu-url"><input class="pu-url-input" readonly value="${escapeHtml(url)}" aria-label="Poll link">${copyButton(url)}</div>
  <p class="pu-pl-hint"><a href="${escapeHtml(url)}" target="_blank" rel="noopener">See it as a guest</a> · guests confirm their email with a code</p>
</section>`
    : ''

  const book = open
    ? `<form id="pu-book" method="post" action="/dashboard/polls/${poll.id}/book" class="pu-card pu-pl-side">${csrfField(d.csrf)}
  <h2>Book it</h2>
  ${
    best !== null
      ? `<p class="pu-pl-pick">Pick a time on the left. Best so far: <strong>${escapeHtml(shortDay(best, tz))}, ${escapeHtml(clock(best, tz))}</strong></p>`
      : '<p class="pu-pl-pick pu-muted">Available once someone answers.</p>'
  }
  <label for="address">Meeting in person? Address</label>
  <input id="address" name="address" maxlength="300" placeholder="Empty: ${escapeHtml(d.eventType ? locationLabel(d.eventType) : 'the usual place')}">
  <button class="pu-btn pu-pl-go" type="submit"${answered.length === 0 ? ' disabled' : ''}>Book and invite ${total}</button>
  <p class="pu-pl-hint">Everyone in People gets an invitation, answered or not. Nobody sees the others' addresses.</p>
</form>`
    : ''

  const booked = poll.bookingId
    ? d.bookingGone
      ? `<section class="pu-card pu-pl-done"><h2>Cancelled</h2><p>The meeting from this poll was cancelled. <a href="/dashboard/bookings/${encodeURIComponent(poll.bookingId)}">See the booking</a></p></section>`
      : `<section class="pu-card pu-pl-done"><h2>Booked</h2>${
        d.bookedStart ? `<p><strong>${escapeHtml(dayLabel(d.bookedStart, tz))}, ${escapeHtml(clock(d.bookedStart, tz))}</strong></p>` : ''
      }<p><a href="/dashboard/bookings/${encodeURIComponent(poll.bookingId)}">Open the booking</a> to move or cancel it for everyone.</p></section>`
    : ''

  const person = (p: PollParticipant & { link: string }) => {
    const state = p.answeredAt === null
      ? '<span class="pu-pl-state pu-pl-state-wait">Waiting</span>'
      : `<span class="pu-pl-state">Answered ${escapeHtml(shortDay(p.answeredAt, tz))}</span>`
    const seg = TIERS.map(([value, label]) =>
      `<label><input type="radio" name="tier_${escapeHtml(p.email)}" value="${value}"${p.tier === value ? ' checked' : ''} onchange="this.form.requestSubmit()">${label}</label>`,
    ).join('')
    return `<li class="pu-pl-person">
  <span class="pu-pl-avatar" aria-hidden="true">${initials(p)}</span>
  <span class="pu-pl-who"><strong>${name(p)}</strong> ${state}<br><span class="pu-muted">${escapeHtml(p.email)}${p.listed ? '' : ' · not on your list'}</span>${p.note ? `<br><span class="pu-pl-note">“${escapeHtml(p.note)}”</span>` : ''}</span>
  <span class="pu-seg pu-pl-tier" role="radiogroup" aria-label="How important ${name(p)} is">${seg}</span>
  ${open ? copyLink(p.link, 'Copy personal link') : ''}
</li>`
  }

  const people =
    total === 0
      ? ''
      : `<form method="post" action="/dashboard/polls/${poll.id}/people" class="pu-card pu-pl-people">${csrfField(d.csrf)}
  <h2>People</h2>
  <p class="pu-pl-hint">Importance is yours alone: guests never see it. A personal link lets someone answer without the email code; send it only to them.</p>
  <ul>${participants.map(person).join('')}</ul>
  <noscript><button class="pu-btn pu-btn-ghost" type="submit">Save importance</button></noscript>
</form>`

  return (
    dashboardShell.top(d, poll.title, 'polls') +
    `<p class="pu-muted" style="margin:0 0 .5rem;font-size:.875rem"><a href="/dashboard/polls">&larr; Polls</a></p>
<header class="pu-pl-head">
  <div><h1>${escapeHtml(poll.title)}</h1><p class="pu-muted">${facts}</p></div>
  ${status}
</header>
${d.error ? `<p class="pu-err" role="alert">${escapeHtml(d.error)}</p>` : ''}
<div class="pu-pl-progress" aria-label="${answered.length} of ${total} answered"><span style="width:${pct(answered.length)}%"></span></div>
<p class="pu-pl-hint">${answered.length} of ${total} answered</p>
${booked}
<div class="pu-pl-layout">
  <div class="pu-pl-main">${board}${people}</div>
  <aside class="pu-pl-aside">${share}${book}</aside>
</div>
${open ? `<form method="post" action="/dashboard/polls/${poll.id}/close" class="pu-pl-close">${csrfField(d.csrf)}<button class="pu-btn-plain" type="submit">Close the poll without booking</button></form>` : ''}` +
    dashboardShell.bottom(d.brandName)
  )
}
