/**
 * Meeting polls over HTTP: the guest's page (`/p/:id`) and the host's.
 *
 * The guest side has no session and creates no user. An address is proven
 * once by an emailed code (typed, so a mail scanner that opens links cannot
 * use it up), then remembered in a cookie that is signed for one poll.
 */

import { Hono, type Context, type MiddlewareHandler } from 'hono'
import type { EnginePorts } from '../ports.js'
import type { SlotService } from '../engine.js'
import { dayRange } from '../engine.js'
import type { App, Vars } from './dashboard-routes.js'
import { isValidEmail } from '../core/domain/booking-service.js'
import { pollCodeEmail } from '../core/email-templates.js'
import { bookingFootprint } from '../core/slots/engine.js'
import { intervalToBuckets } from '../core/slots/intervals.js'
import { isValidTimeZone, localDateString } from '../core/time/zone.js'
import {
  MAX_POLL_OPTIONS,
  MAX_POLL_PARTICIPANTS,
  MAX_POLL_PLACES,
  POLL_CODE_TTL_MS,
  matchPhoto,
  newPollCode,
  parseInvitees,
  pollCodeHash,
  pollHoldId,
  pollIdentity,
  pollIdentityToken,
  rankOptions,
  readResponse,
  type Poll,
  type PollParticipant,
  type PollResponse,
  type PollTier,
} from '../core/domain/polls.js'
import { errorPage, shellFoot, shellHead } from './pages/booking.js'
import { MAX_SCENE_FACES, MAX_STORY_LINES } from './pages/poll-scene.js'
import { hostPollPage, newPollPage, pollCodePage, pollPage, pollsPage, type NewPollData, type PollPageData } from './pages/polls.js'

type Env = Record<string, unknown>

const DAY_MS = 86_400_000
const MAX_RANGE_DAYS = 21
const COOKIE = 'punctual_poll'
/** Photos per save. Telegram or Gmail pictures are tens of kilobytes; a phone's own are megabytes. */
const MAX_SCENE_UPLOAD_BYTES = 12 * 1024 * 1024
const PHOTOS_TOO_BIG = 'Those photos are too large together. Upload a few at a time, or smaller pictures: the story is kept.'

// ---------------------------------------------------------------------------
// Guest
// ---------------------------------------------------------------------------

export function buildPollRoutes(ports: EnginePorts): Hono<{ Bindings: Env }> {
  const app = new Hono<{ Bindings: Env }>()
  type C = Context<{ Bindings: Env }>
  const secure = ports.config.baseUrl.startsWith('https://') ? '; Secure' : ''

  const message = (c: C, title: string, text: string, status: 404 | 429) =>
    c.html(shellHead({ title, brandName: ports.config.brandName }) + errorPage(title, text) + shellFoot(), status)

  async function load(c: C, tzParam: string | undefined): Promise<PollPageData | null> {
    const repos = ports.repositories({ consistency: 'bookmark' })
    const poll = await repos.polls.byId(c.req.param('id') ?? '')
    if (!poll) return null
    const [host, eventType, booking] = await Promise.all([
      repos.users.byId(poll.hostUserId),
      repos.eventTypes.byId(poll.eventTypeId),
      poll.bookingId ? repos.bookings.byId(poll.bookingId) : null,
    ])
    if (!host || !eventType) return null
    const given = tzParam && isValidTimeZone(tzParam) ? tzParam : undefined
    const cf = (c.req.raw as { cf?: { timezone?: string } }).cf?.timezone
    return {
      brandName: ports.config.brandName,
      baseUrl: ports.config.baseUrl,
      poll,
      host,
      eventType,
      tz: given ?? (cf && isValidTimeZone(cf) ? cf : host.tz),
      tzGuessed: !given,
      ...(booking?.status === 'confirmed' ? { bookedStart: booking.startUtc } : {}),
    }
  }

  const identity = (c: C, pollId: string) => {
    const raw = (c.req.header('cookie') ?? '').split(';').map((s) => s.trim()).find((s) => s.startsWith(`${COOKIE}=`))
    return pollIdentity(ports.crypto, pollId, raw?.slice(COOKIE.length + 1))
  }
  const remember = async (c: C, pollId: string, email: string) =>
    c.header('set-cookie', `${COOKIE}=${await pollIdentityToken(ports.crypto, pollId, email)}; Path=/p/${pollId}; Max-Age=${90 * 86_400}; HttpOnly; SameSite=Lax${secure}`)

  app.get('/p/:id', async (c) => {
    const ip = c.req.header('cf-connecting-ip') ?? 'unknown'
    if (!(await ports.rateLimiter.check('booking_page:ip', ip, 120, 60)).allowed) return message(c, 'Too many requests', 'Please wait a little and try again.', 429)
    const d = await load(c, c.req.query('tz'))
    if (!d) return message(c, 'Not found', 'That poll does not exist.', 404)
    c.header('cache-control', 'private, no-store')
    // The address of this page is its key.
    c.header('referrer-policy', 'no-referrer')

    // A personal link the host copied. It only signs the browser in: saving
    // is still a POST, so a link preview changes nothing.
    const personal = await pollIdentity(ports.crypto, d.poll.id, c.req.query('k'))
    if (personal) {
      await remember(c, d.poll.id, personal)
      return c.redirect(`/p/${d.poll.id}`, 302)
    }

    const email = await identity(c, d.poll.id)
    const people = email || d.poll.story ? await ports.repositories({ consistency: 'bookmark' }).polls.participants(d.poll.id) : []
    const mine = email ? people.find((p) => p.email === email) : undefined
    if (email) d.email = email
    if (mine) d.response = mine
    if (d.poll.story && !mine?.answeredAt) {
      // Only what the host chose to show: the guest, or everyone they named
      // themselves. Never an address, never an uninvited stranger.
      const shown = d.poll.showGuests ? people.filter((p) => p.listed).sort((a, b) => a.name.localeCompare(b.name)) : mine ? [mine] : []
      // A crowded wall still has the guest who is looking at it.
      const wall = shown.length > MAX_SCENE_FACES && mine && !shown.slice(0, MAX_SCENE_FACES).includes(mine) ? [...shown.slice(0, MAX_SCENE_FACES - 1), mine] : shown
      d.scene = { name: mine?.name ?? '', faces: wall.map((p) => ({ name: p.name, avatarKey: p.avatarKey })) }
    }
    return c.html(pollPage({ ...d, saved: c.req.query('saved') === '1' }))
  })

  app.post('/p/:id', async (c) => {
    const form = await c.req.formData()
    const d = await load(c, String(form.get('tz') ?? ''))
    if (!d) return message(c, 'Not found', 'That poll does not exist.', 404)
    const { poll } = d
    if (poll.status !== 'open') return c.html(pollPage(d), 409)

    const repos = ports.repositories({ consistency: 'bookmark' })
    const now = ports.clock.now()
    const response: PollResponse = readResponse(poll, form, d.tz)
    const known = await identity(c, poll.id)
    const email = known ?? String(form.get('email') ?? '').trim().toLowerCase()
    const page: PollPageData = { ...d, response, ...(known ? { email: known } : {}) }
    if (response.name === '') return c.html(pollPage({ ...page, error: 'Please tell us your name.' }), 400)
    if (!isValidEmail(email)) return c.html(pollPage({ ...page, error: 'Please enter a valid email address.' }), 400)

    const save = async () => {
      if (!(await repos.polls.saveResponse(poll.id, email, response, now))) return c.html(pollPage({ ...page, error: 'This poll has just closed.' }), 409)
      await remember(c, poll.id, email)
      return c.redirect(`/p/${poll.id}?saved=1&tz=${encodeURIComponent(response.tz)}`, 303)
    }
    if (known) return save()

    const code = String(form.get('code') ?? '').replace(/\s/g, '')
    if (code !== '') {
      if (await repos.polls.redeemCode(poll.id, email, await pollCodeHash(ports.crypto, poll.id, email, code), now)) return save()
      return c.html(pollCodePage({ ...d, email, response, error: 'That code is wrong or has expired. Check the latest email, or go back to get a new code.' }), 400)
    }

    // Sends mail to an address a stranger typed: bounded per address, per
    // network and per poll, and only reachable with the poll's secret link.
    const ip = c.req.header('cf-connecting-ip') ?? 'unknown'
    for (const [scope, id, limit] of [['poll_code_email', email, 6], ['poll_code_ip', ip, 30], ['poll_code_poll', poll.id, 60]] as const) {
      if (!(await ports.rateLimiter.check(scope, id, limit, 3600)).allowed) return c.html(pollPage({ ...page, error: 'Too many codes requested. Please try again in an hour.' }), 429)
    }
    // Addresses that only asked for a code do not take up a place.
    const people = (await repos.polls.participants(poll.id)).filter((p) => p.listed || p.answeredAt !== null)
    if (people.length >= MAX_POLL_PARTICIPANTS && !people.some((p) => p.email === email)) return c.html(pollPage({ ...page, error: 'This poll is full.' }), 409)

    const fresh = newPollCode()
    await repos.polls.setCode(poll.id, email, await pollCodeHash(ports.crypto, poll.id, email, fresh), now + POLL_CODE_TTL_MS, now)
    const mail = pollCodeEmail({
      brandName: ports.config.brandName,
      supportEmail: ports.config.supportEmail,
      title: poll.title,
      hostName: d.host.name || d.host.slug,
      code: fresh,
    })
    try {
      await ports.email.send({ to: email, subject: mail.subject, html: mail.html, text: mail.text })
    } catch (err) {
      console.error('[punctual] poll code email failed', err)
      return c.html(pollPage({ ...page, error: 'We could not send the code. Please try again in a minute.' }), 502)
    }
    return c.html(pollCodePage({ ...d, email, response }))
  })

  return app
}

// ---------------------------------------------------------------------------
// Host
// ---------------------------------------------------------------------------

type Ctx = Context<{ Bindings: Env; Variables: Vars }>

export interface PollDashboardDeps {
  ports: EnginePorts
  slots: SlotService
  requireSession: MiddlewareHandler<{ Bindings: Env; Variables: Vars }>
  csrfOk(c: Ctx, form: FormData): Promise<boolean>
  csrfRejected(c: Ctx): Response | Promise<Response>
  advanceBookmark(c: Ctx): Promise<void>
  notFound(c: Ctx): Response | Promise<Response>
  storeUploadedImage(file: File | string | null): Promise<{ ok: true; key: string } | { ok: false; message: string }>
}

export function mountPollDashboard(app: App, deps: PollDashboardDeps): void {
  const { ports, slots, requireSession, csrfOk, csrfRejected, advanceBookmark, notFound, storeUploadedImage } = deps
  const chrome = (c: Ctx) => ({
    brandName: ports.config.brandName,
    user: c.get('user'),
    csrf: c.get('csrf'),
    emailDelivery: ports.config.emailDelivery,
    ...(ports.config.emailProblem ? { emailProblem: ports.config.emailProblem } : {}),
  })

  /** The people that count: named by the host, or answered with a proven address. */
  const peopleOf = async (c: Ctx, poll: Poll): Promise<PollParticipant[]> =>
    (await c.get('repos').polls.participants(poll.id)).filter((p) => p.listed || p.answeredAt !== null)

  const ownPoll = async (c: Ctx): Promise<Poll | null> => {
    const poll = await c.get('repos').polls.byId(c.req.param('id') ?? '')
    return poll?.hostUserId === c.get('user').id ? poll : null
  }

  async function newPollData(c: Ctx, get: (k: string) => string | undefined): Promise<NewPollData> {
    const user = c.get('user')
    const now = ports.clock.now()
    // A real calendar day only: 2026-02-30 parses, then breaks the day arithmetic.
    const date = (v: string | undefined, fallback: number) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v) ? v : localDateString(fallback, user.tz))
    const eventTypes = (await c.get('repos').eventTypes.listForUser(user.id)).filter((e) => e.active && e.ownerUserId === user.id)
    const eventType = eventTypes.find((e) => e.id === get('et'))
    const from = date(get('from'), now + 7 * DAY_MS)
    const to = date(get('to'), now + 14 * DAY_MS)
    const data: NewPollData = { ...chrome(c), eventTypes, from, to, ...(eventType ? { eventType } : {}) }
    if (!eventType) return data
    const range = { start: dayRange(from, user.tz).start, end: dayRange(to, user.tz).end }
    if (range.end <= range.start || range.end - range.start > (MAX_RANGE_DAYS + 1) * DAY_MS) return { ...data, error: `Choose up to ${MAX_RANGE_DAYS} days, in order.` }
    return { ...data, slots: await slots.forEventType({ eventType, hostUsers: [user], range, scope: { consistency: 'bookmark' } }) }
  }

  async function renderPoll(c: Ctx, poll: Poll, error?: string): Promise<string> {
    const people = await peopleOf(c, poll)
    const base = ports.config.baseUrl.replace(/\/$/, '')
    return hostPollPage({
      ...chrome(c),
      baseUrl: base,
      poll,
      eventType: await c.get('repos').eventTypes.byId(poll.eventTypeId),
      participants: await Promise.all(
        people.map(async (p) => ({ ...p, link: `${base}/p/${poll.id}?k=${encodeURIComponent(await pollIdentityToken(ports.crypto, poll.id, p.email))}` })),
      ),
      ranked: rankOptions(poll.options, people),
      ...(error ? { error } : {}),
    })
  }

  app.get('/dashboard/polls', requireSession, async (c) => c.html(pollsPage({ ...chrome(c), polls: await c.get('repos').polls.listForHost(c.get('user').id) })))

  app.get('/dashboard/polls/new', requireSession, async (c) => c.html(newPollPage(await newPollData(c, (k) => c.req.query(k)))))

  app.post('/dashboard/polls', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const text = (k: string, max: number) => String(form.get(k) ?? '').trim().slice(0, max)
    const draft = {
      title: text('title', 120),
      message: text('message', 1000),
      places: text('places', 1000),
      invitees: text('invitees', 10_000),
      starts: [...new Set(form.getAll('start').map(Number))].sort((a, b) => a - b),
    }
    const data = await newPollData(c, (k) => text(k, 100))
    const fail = (error: string) => c.html(newPollPage({ ...data, draft, error }), 400)
    const { eventType } = data
    if (!eventType || !data.slots) return fail(data.error ?? 'Choose the meeting length first.')
    if (draft.title === '') return fail('Give the meeting a name.')
    if (draft.starts.length < 2) return fail('Tick at least two times.')
    if (draft.starts.length > MAX_POLL_OPTIONS) return fail(`Tick ${MAX_POLL_OPTIONS} times at most.`)
    // The same check a booking would run, now rather than after the votes are in.
    const free = new Set(data.slots.map((s) => s.start))
    if (draft.starts.some((t) => !free.has(t))) return fail('One of those times is no longer free. The list below is up to date.')
    const invitees = parseInvitees(draft.invitees)
    if (invitees.bad.length > 0) return fail(`No email address in: ${invitees.bad.slice(0, 3).join('; ')}`)
    if (invitees.people.length > MAX_POLL_PARTICIPANTS) return fail(`Invite ${MAX_POLL_PARTICIPANTS} people at most.`)

    const poll: Poll = {
      id: ports.crypto.randomToken(12),
      hostUserId: c.get('user').id,
      eventTypeId: eventType.id,
      title: draft.title,
      message: draft.message,
      options: draft.starts,
      places: [...new Set(draft.places.split(/\r?\n/).map((p) => p.trim().slice(0, 100)).filter(Boolean))].slice(0, MAX_POLL_PLACES),
      status: 'open',
      bookingId: null,
      createdAt: ports.clock.now(),
      story: '',
      showGuests: false,
    }
    const length = eventType.durationMinutes * 60_000
    const buckets = new Set(poll.options.flatMap((t) => intervalToBuckets(bookingFootprint(t, t + length, eventType))))
    const created = await c.get('repos').polls.create(poll, invitees.people, { id: pollHoldId(poll.id), expiresAt: poll.options.at(-1)!, buckets: [...buckets] })
    if (!created) return fail('One of those times is already held, perhaps by a poll you have just created. Check Polls.')
    await advanceBookmark(c)
    return c.redirect(`/dashboard/polls/${poll.id}`, 302)
  })

  app.get('/dashboard/polls/:id', requireSession, async (c) => {
    const poll = await ownPoll(c)
    return poll ? c.html(await renderPoll(c, poll)) : notFound(c)
  })

  app.post('/dashboard/polls/:id/people', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const poll = await ownPoll(c)
    if (!poll) return notFound(c)
    const tiers: Record<string, PollTier> = {}
    for (const [k, v] of form.entries()) {
      if (k.startsWith('tier_') && (v === 'required' || v === 'normal' || v === 'optional')) tiers[k.slice(5)] = v
    }
    await c.get('repos').polls.setTiers(poll.id, tiers)
    await advanceBookmark(c)
    return c.redirect(`/dashboard/polls/${poll.id}`, 302)
  })

  app.post('/dashboard/polls/:id/scene', requireSession, async (c) => {
    // Every file is held in memory before the first is decoded, and one
    // decode of a phone photo alone takes most of a Worker's memory.
    if (Number(c.req.header('content-length') ?? 0) > MAX_SCENE_UPLOAD_BYTES) {
      const poll = await ownPoll(c)
      return poll ? c.html(await renderPoll(c, poll, PHOTOS_TOO_BIG), 413) : notFound(c)
    }
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const poll = await ownPoll(c)
    if (!poll) return notFound(c)
    const scene = { story: String(form.get('story') ?? '').trim().slice(0, 1000), showGuests: form.get('show_guests') === '1' }
    if (scene.story.split(/\r?\n/).filter((l) => l.trim()).length > MAX_STORY_LINES) {
      return c.html(await renderPoll(c, poll, `Keep the story to ${MAX_STORY_LINES} lines. Nothing was saved.`), 400)
    }
    const files = form.getAll('photos').filter((f): f is File => typeof f !== 'string' && f.size > 0)
    if (files.reduce((sum, f) => sum + f.size, 0) > MAX_SCENE_UPLOAD_BYTES) return c.html(await renderPoll(c, poll, PHOTOS_TOO_BIG), 413)
    // The words first: a photo that fails must not take them down with it.
    await c.get('repos').polls.setScene(poll.id, scene, [])
    const people = await peopleOf(c, poll)
    const photos: Array<{ email: string; avatarKey: string }> = []
    const problems: string[] = []
    // One at a time: each is decoded in full, and a Worker's memory is small.
    for (const file of files.slice(0, MAX_POLL_PARTICIPANTS)) {
      const person = matchPhoto(file.name, people)
      if (!person) {
        problems.push(`${file.name}: no such guest`)
        continue
      }
      const stored = await storeUploadedImage(file)
      if (stored.ok) photos.push({ email: person.email, avatarKey: stored.key })
      else problems.push(`${file.name}: ${stored.message}`)
    }
    if (photos.length > 0) await c.get('repos').polls.setScene(poll.id, scene, photos)
    await advanceBookmark(c)
    if (problems.length > 0) return c.html(await renderPoll(c, { ...poll, ...scene }, `Saved, except: ${problems.join('; ')}`), 400)
    return c.redirect(`/dashboard/polls/${poll.id}`, 302)
  })

  app.post('/dashboard/polls/:id/close', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const poll = await ownPoll(c)
    if (!poll) return notFound(c)
    const repos = c.get('repos')
    // Released on every attempt, so a close that died halfway is finished by the next click.
    if ((await repos.polls.close(poll.id)) || poll.status === 'closed') await repos.slotLocks.releaseHold(pollHoldId(poll.id))
    await advanceBookmark(c)
    return c.redirect(`/dashboard/polls/${poll.id}`, 302)
  })

  app.post('/dashboard/polls/:id/book', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const poll = await ownPoll(c)
    if (!poll) return notFound(c)
    const user = c.get('user')
    const repos = c.get('repos')
    const start = Number(form.get('start'))
    const eventType = await repos.eventTypes.byId(poll.eventTypeId)
    if (!eventType || !poll.options.includes(start)) return c.html(await renderPoll(c, poll, 'Pick one of the times.'), 400)
    if (!(await repos.polls.claimBooking(poll.id, ports.clock.now()))) return c.html(await renderPoll(c, poll, 'This poll is already booked or closed. Reload the page.'), 409)
    // Read after the claim: from here on no answer is accepted, so nobody is told "saved" and then left out.
    const people = await peopleOf(c, poll)
    // The first person to answer stands in wherever a booking names one guest.
    const lead = people.find((p) => p.answeredAt !== null)
    if (!lead) {
      await repos.polls.finishBooking(poll.id, null)
      return c.html(await renderPoll(c, poll, 'Nobody has answered yet.'), 400)
    }

    const others = people.length - 1
    let bookingId: string | null = null
    let reason = ''
    try {
      const outcome = await ports.coordinator.book(user.id, {
        eventTypeId: eventType.id,
        hostUserIds: [user.id],
        start,
        end: start + eventType.durationMinutes * 60_000,
        guestName: others > 0 ? `${lead.name} and ${others} ${others === 1 ? 'other' : 'others'}` : lead.name,
        guestEmail: lead.email,
        guestTimezone: lead.tz,
        answers: {},
        holdId: pollHoldId(poll.id),
        idempotencyKey: pollHoldId(poll.id),
        group: {
          pollId: poll.id,
          title: poll.title,
          description: poll.message,
          inPersonAt: String(form.get('address') ?? '').trim().slice(0, 300) || null,
          // Someone who never answered has no known zone: the host's is the honest default.
          guests: people.map((p) => ({ email: p.email, name: p.name || p.email, tz: p.answeredAt === null ? user.tz : p.tz })),
        },
      })
      if (outcome.ok) bookingId = outcome.booking.id
      else reason = outcome.reason
    } finally {
      await repos.polls.finishBooking(poll.id, bookingId)
      await advanceBookmark(c)
    }
    if (!bookingId) {
      const why = !eventType.active
        ? `"${eventType.title}" is hidden from your booking page, and a hidden meeting type takes no bookings. Make it visible again, then book.`
        : reason === 'slot_taken' || reason === 'outside_availability'
          ? `That time cannot be booked now. Either something is on your calendar or outside your hours then, or "${eventType.title}" has a minimum notice or daily limit that rules it out. Change that, or pick another time.`
          : 'The meeting could not be booked. Please try again.'
      return c.html(await renderPoll(c, { ...poll, status: 'open' }, why), 409)
    }
    return c.redirect(`/dashboard/polls/${poll.id}`, 302)
  })
}
