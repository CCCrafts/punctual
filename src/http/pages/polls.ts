/**
 * Poll pages: the one a guest votes on, and the host's three.
 *
 * The guest page shows no other guest: no names, no counts, no tiers. Every
 * form works without script; the one script only corrects the time zone.
 */

import type { DashboardChrome } from './dashboard.js'
import { MAX_STORY_LINES, SCENE_CSS, pollScene, storyLines, type SceneFace } from './poll-scene.js'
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
  response?: PollResponse
  error?: string
  saved?: boolean
  bookedStart?: number
  /** The opening scene, for someone who has not answered yet. */
  scene?: { name: string; faces: SceneFace[] }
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
    `<header class="pu-event-header">
  <div class="pu-host">${avatarHtml({ key: host.avatarKey, name, size: 48 })}<div><p class="pu-host-name">${escapeHtml(name)}</p>${
    host.company ? `<p class="pu-host-org">${escapeHtml(host.company)}</p>` : ''
  }</div></div>
  <h1>${escapeHtml(poll.title)}</h1>
  ${poll.message ? `<p style="white-space:pre-line">${escapeHtml(poll.message)}</p>` : ''}
  <ul class="pu-meta"><li>${d.eventType.durationMinutes} min</li>${poll.places.length === 0 ? `<li>${escapeHtml(locationLabel(d.eventType))}</li>` : ''}</ul>
</header>`
  )
}

const pollFoot = (d: PollPageData) => shellFoot(true, false, d.host.company)

export function pollPage(d: PollPageData): string {
  const { poll, tz } = d
  if (poll.status !== 'open' && poll.status !== 'booking') {
    const when = d.bookedStart
      ? `<p>The meeting is set for <strong>${escapeHtml(dayLabel(d.bookedStart, tz))}, ${escapeHtml(clock(d.bookedStart, tz))}</strong> (${escapeHtml(tz.replace(/_/g, ' '))}). The invitation is in your email.</p>`
      : '<p>This poll is closed.</p>'
    return pollHead(d) + `<section class="pu-card">${when}</section>` + pollFoot(d)
  }
  const answer = (t: number) => d.response?.answers[String(t)]
  const row = (t: number) => {
    const opt = (value: string, label: string, on: boolean) =>
      `<label><input type="radio" name="t_${t}" value="${value}"${on ? ' checked' : ''}>${label}</label>`
    return `<fieldset class="pu-poll-row"><legend>${escapeHtml(clock(t, tz))} – ${escapeHtml(clock(t + d.eventType.durationMinutes * 60_000, tz))}</legend>
  <span class="pu-seg">${opt('yes', 'Yes', answer(t) === 'yes')}${opt('maybe', 'If needed', answer(t) === 'maybe')}${opt('no', 'No', !answer(t))}</span></fieldset>`
  }
  const places =
    poll.places.length > 0
      ? `<h2 class="pu-poll-day">Where would you like to meet?</h2>
${poll.places.map((p) => `<label class="pu-check"><input type="checkbox" name="place" value="${escapeHtml(p)}"${d.response?.places.includes(p) ? ' checked' : ''}> ${escapeHtml(p)}</label>`).join('\n')}`
      : ''
  const who = d.email
    ? `<p class="pu-muted">Answering as <strong>${escapeHtml(d.email)}</strong></p><input type="hidden" name="email" value="${escapeHtml(d.email)}">`
    : `<label for="email">Your email</label><input id="email" name="email" type="email" autocomplete="email" required maxlength="254">
  <p class="pu-muted" style="font-size:.8125rem">We send a six-digit code to check it is you. No account needed.</p>`
  return (
    pollHead(d) +
    (d.scene ? `<style>${SCENE_CSS}</style>${pollScene(storyLines(poll.story, d.scene.name), d.scene.faces)}` : '') +
    (d.saved ? '<p class="pu-notice" role="status"><strong>Saved, thank you.</strong> You will get an invitation when the time is chosen. You can change your answers here until then.</p>' : '') +
    (d.error ? `<p class="pu-err" role="alert">${escapeHtml(d.error)}</p>` : '') +
    `<form class="pu-tz-form" method="get" action="/p/${poll.id}"><label for="pu-tz" style="margin:0 .5rem 0 0">Times in</label>
  <select id="pu-tz" name="tz" onchange="this.form.submit()" style="width:auto;max-width:15rem">${timezoneOptionsHtml(tz)}</select>
  <noscript><button class="pu-btn pu-btn-ghost" type="submit">Set</button></noscript></form>
<form method="post" action="/p/${poll.id}">
  <input type="hidden" name="tz" value="${escapeHtml(tz)}">
  ${byDay(poll.options, tz).map((day) => `<h2 class="pu-poll-day">${escapeHtml(dayLabel(day[0]!, tz))}</h2>${day.map(row).join('\n')}`).join('\n')}
  ${places}
  <label for="name">Your name</label><input id="name" name="name" autocomplete="name" required maxlength="100" value="${escapeHtml(d.response?.name ?? '')}">
  ${who}
  <label for="note">Anything to add? (optional)</label><textarea id="note" name="note" maxlength="500">${escapeHtml(d.response?.note ?? '')}</textarea>
  <p style="margin-top:1.25rem"><button class="pu-btn" type="submit">Save my times</button></p>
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
    `<section class="pu-card"><h2 style="margin-top:0">Check your email</h2>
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
  error?: string
}

export function hostPollPage(d: HostPollData): string {
  const { poll, participants } = d
  const tz = d.user.tz
  const url = `${d.baseUrl.replace(/\/$/, '')}/p/${poll.id}`
  const open = poll.status === 'open' || poll.status === 'booking'
  const answered = participants.filter((p) => p.answeredAt !== null)
  const name = (p: PollParticipant) => escapeHtml(p.name || p.email)
  const mark = { yes: 'Yes', maybe: 'If needed' }
  const urlBox = (value: string, label: string) =>
    `<div class="pu-url"><input class="pu-url-input" readonly value="${escapeHtml(value)}" aria-label="${escapeHtml(label)}">${copyButton(value)}</div>`
  const best = answered.length > 0 ? d.ranked[0]!.start : null

  const bookForm = open
    ? `<form method="post" action="/dashboard/polls/${poll.id}/book" class="pu-card" style="margin-top:1.25rem">${csrfField(d.csrf)}
  <h2 style="margin-top:0">Pick the time</h2>
  ${d.ranked
    .map(
      (o) => `<label class="pu-check"><input type="radio" name="start" value="${o.start}" required${o.start === best ? ' checked' : ''}> <span><strong>${escapeHtml(shortDay(o.start, tz))}, ${escapeHtml(clock(o.start, tz))}</strong> · ${o.yes} yes${o.maybe ? `, ${o.maybe} if needed` : ''}${
        o.missingRequired.length > 0 ? ` · <span style="color:var(--pu-status-danger)">without ${o.missingRequired.map(name).join(', ')}</span>` : ''
      }</span></label>`,
    )
    .join('')}
  <label for="address">In person? Enter the address. Leave empty for: ${escapeHtml(d.eventType ? locationLabel(d.eventType) : 'the usual place')}</label>
  <input id="address" name="address" maxlength="300">
  ${
    poll.places.length > 0
      ? `<p class="pu-muted" style="font-size:.875rem">Votes: ${poll.places.map((pl) => `${escapeHtml(pl)} ${participants.filter((p) => p.places.includes(pl)).length}`).join(' · ')}</p>`
      : ''
  }
  <p style="margin-top:1.25rem"><button class="pu-btn" type="submit"${answered.length === 0 ? ' disabled' : ''}>Book it and invite ${participants.length}</button></p>
  <p class="pu-muted" style="font-size:.8125rem">Everyone below gets an invitation, including people who have not answered. They do not see each other's addresses.</p></form>`
    : ''

  return (
    dashboardShell.top(d, poll.title, 'polls') +
    `<h1>${escapeHtml(poll.title)}</h1>
${d.error ? `<p class="pu-err" role="alert">${escapeHtml(d.error)}</p>` : ''}
${open ? `<p>Send this link to everyone:</p>${urlBox(url, 'Poll link')}` : ''}
${poll.bookingId ? `<p class="pu-notice">Booked. <a href="/dashboard/bookings/${encodeURIComponent(poll.bookingId)}">Open the booking</a></p>` : ''}
${poll.status === 'closed' ? '<p class="pu-notice">This poll is closed.</p>' : ''}
<p class="pu-muted">${answered.length} of ${participants.length} answered</p>
${bookForm}
${
  open
    ? `<form method="post" enctype="multipart/form-data" action="/dashboard/polls/${poll.id}/scene" class="pu-card" style="margin-top:1.25rem">${csrfField(d.csrf)}
  <h2 style="margin-top:0">Opening scene (optional)</h2>
  <p class="pu-muted">A short animation above the times: a small studio where agents light up your story line by line, then the guest appears. Leave the lines empty for no scene.</p>
  <label for="story">Story, one line per moment, up to ${MAX_STORY_LINES}. {name} becomes the guest's first name</label>
  <textarea id="story" name="story" maxlength="1000" rows="5" placeholder="Hi, {name}. Last night a small team built something for you.&#10;One studied how others find a time for a meeting.&#10;One designed it. Another told it what was wrong.&#10;One wrote the code. Others reviewed it.&#10;The one thing they could not decide: when you are free.">${escapeHtml(poll.story)}</textarea>
  <label for="photos">Guest photos. Name each file after the person or their email</label>
  <input id="photos" name="photos" type="file" accept="image/png,image/jpeg,image/webp" multiple>
  <p class="pu-muted" style="font-size:.8125rem">${participants.filter((p) => p.avatarKey).length} of ${participants.length} have a photo. Without one, the guest's initial is shown.</p>
  <label class="pu-check"><input type="checkbox" name="show_guests" value="1"${poll.showGuests ? ' checked' : ''}> Show all guests to each other in the scene. Off: each guest sees only themselves</label>
  <p><button class="pu-btn pu-btn-ghost" type="submit">Save the scene</button></p></form>`
    : ''
}
${
  participants.length === 0
    ? ''
    : `<form method="post" action="/dashboard/polls/${poll.id}/people" class="pu-card" style="margin-top:1.25rem">${csrfField(d.csrf)}
  <h2 style="margin-top:0">People</h2>
  <div class="pu-docs-table-wrap"><table class="pu-dash-table"><thead><tr><th>Who</th><th>How important</th>${poll.options.map((t) => `<th style="white-space:nowrap;padding:0 .6rem">${escapeHtml(shortDay(t, tz))}<br>${escapeHtml(clock(t, tz))}</th>`).join('')}</tr></thead><tbody>
  ${participants
    .map(
      (p) => `<tr><td><strong>${name(p)}</strong><br><span class="pu-muted">${escapeHtml(p.email)}${p.listed ? '' : ' · not on your list'}</span>${p.note ? `<br>${escapeHtml(p.note)}` : ''}</td>
  <td><select name="tier_${escapeHtml(p.email)}" aria-label="How important ${name(p)} is" style="width:9.5rem">${(['required', 'normal', 'optional'] as const).map((t) => `<option value="${t}"${p.tier === t ? ' selected' : ''}>${{ required: 'Must attend', normal: 'Normal', optional: 'Optional' }[t]}</option>`).join('')}</select></td>
  ${poll.options.map((t) => `<td style="text-align:center;white-space:nowrap">${p.answeredAt === null ? '<span class="pu-muted">…</span>' : (mark[p.answers[String(t)]!] ?? '–')}</td>`).join('')}</tr>`,
    )
    .join('')}</tbody></table></div>
  <p><button class="pu-btn pu-btn-ghost" type="submit">Save importance</button> <span class="pu-muted" style="font-size:.8125rem">Only you see this.</span></p></form>`
}
${
  open && participants.length > 0
    ? `<details class="pu-card" style="margin-top:1.25rem"><summary>Personal links, if someone cannot get the code</summary>
  <p class="pu-muted" style="font-size:.8125rem">Whoever opens a personal link answers as that person. Send each one only to its owner.</p>
  ${participants.map((p) => `<p style="margin:.75rem 0 .25rem">${name(p)}</p>${urlBox(p.link, `Personal link for ${p.email}`)}`).join('')}</details>`
    : ''
}
${open ? `<form method="post" action="/dashboard/polls/${poll.id}/close" style="margin-top:1.25rem">${csrfField(d.csrf)}<button class="pu-btn-plain" type="submit">Close the poll without booking</button></form>` : ''}` +
    dashboardShell.bottom(d.brandName)
  )
}
