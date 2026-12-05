/** Poll storage. Takes the request's D1 session, like every other repository. */

import type { Poll, PollParticipant } from '../../core/domain/polls.js'
import { POLL_CODE_ATTEMPTS } from '../../core/domain/polls.js'
import type { PollRepository } from '../../ports.js'

/** A booking attempt that died midway stops blocking the poll after this long. */
const STALE_BOOKING_MS = 2 * 60_000

type Row = Record<string, unknown>

function mapPoll(r: Row | null): Poll | null {
  if (!r) return null
  return {
    id: String(r['id']),
    hostUserId: String(r['host_user_id']),
    eventTypeId: String(r['event_type_id']),
    title: String(r['title']),
    message: String(r['message'] ?? ''),
    options: JSON.parse(String(r['options_json'])),
    places: JSON.parse(String(r['places_json'] ?? '[]')),
    status: String(r['status']) as Poll['status'],
    bookingId: r['booking_id'] == null ? null : String(r['booking_id']),
    createdAt: Number(r['created_at']),
    story: String(r['story'] ?? ''),
    showGuests: Number(r['show_guests']) === 1,
  }
}

function mapParticipant(r: Row): PollParticipant {
  return {
    email: String(r['email']),
    name: String(r['name'] ?? ''),
    tz: String(r['tz'] ?? 'UTC'),
    tier: String(r['tier']) as PollParticipant['tier'],
    listed: Number(r['listed']) === 1,
    answers: JSON.parse(String(r['answers_json'] ?? '{}')),
    places: JSON.parse(String(r['places_json'] ?? '[]')),
    note: String(r['note'] ?? ''),
    answeredAt: r['answered_at'] == null ? null : Number(r['answered_at']),
    avatarKey: r['avatar_key'] == null ? null : String(r['avatar_key']),
  }
}

export function createPollRepository(session: D1DatabaseSession): PollRepository {
  const q = (sql: string, ...binds: unknown[]) => session.prepare(sql).bind(...binds)
  const changed = async (sql: string, ...binds: unknown[]) => ((await q(sql, ...binds).run()).meta.changes ?? 0) > 0

  return {
    async create(poll, people, hold) {
      const buckets = JSON.stringify(hold.buckets)
      // The check for an existing hold is inside the insert, and the other
      // two statements depend on it: a double-clicked form makes one poll,
      // not two that block each other's times.
      const [made] = await session.batch([
        q(
          `INSERT INTO polls (id,host_user_id,event_type_id,title,message,options_json,places_json,status,created_at)
           SELECT ?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (
             SELECT 1 FROM slot_holds WHERE host_user_id = ? AND expires_at > ? AND bucket_start IN (SELECT value FROM json_each(?)))`,
          poll.id, poll.hostUserId, poll.eventTypeId, poll.title, poll.message,
          JSON.stringify(poll.options), JSON.stringify(poll.places), poll.status, poll.createdAt,
          poll.hostUserId, poll.createdAt, buckets,
        ),
        q(
          `INSERT INTO poll_participants (poll_id,email,name,tier,listed,created_at)
           SELECT ?, json_extract(value,'$.email'), json_extract(value,'$.name'), json_extract(value,'$.tier'), 1, ? FROM json_each(?) WHERE EXISTS (SELECT 1 FROM polls WHERE id = ?)`,
          poll.id, poll.createdAt, JSON.stringify(people), poll.id,
        ),
        // One statement whatever the number of buckets.
        q(
          `INSERT INTO slot_holds (host_user_id,bucket_start,hold_id,event_type_id,expires_at,created_at)
           SELECT ?, value, ?, ?, ?, ? FROM json_each(?) WHERE EXISTS (SELECT 1 FROM polls WHERE id = ?)`,
          poll.hostUserId, hold.id, poll.eventTypeId, hold.expiresAt, poll.createdAt, buckets, poll.id,
        ),
      ])
      return (made!.meta.changes ?? 0) > 0
    },
    async byId(id) {
      // The meeting as it stands now: moving it makes a new booking.
      return mapPoll(
        await q(
          `SELECT p.*, COALESCE((SELECT id FROM bookings WHERE poll_id = p.id AND status = 'confirmed' LIMIT 1), p.booking_id) AS booking_id
           FROM polls p WHERE p.id = ?`,
          id,
        ).first<Row>(),
      )
    },
    async listForHost(userId) {
      const r = await q('SELECT * FROM polls WHERE host_user_id = ? ORDER BY created_at DESC LIMIT 50', userId).all<Row>()
      return r.results.map((row) => mapPoll(row)!)
    },
    async participants(pollId) {
      const r = await q('SELECT * FROM poll_participants WHERE poll_id = ? ORDER BY created_at, email', pollId).all<Row>()
      return r.results.map(mapParticipant)
    },
    async saveResponse(pollId, email, res, now) {
      // Guarded on the poll still being open, in the same statement.
      return changed(
        `INSERT INTO poll_participants (poll_id,email,name,tz,answers_json,places_json,note,answered_at,created_at)
         SELECT ?,?,?,?,?,?,?,?,? FROM polls WHERE id = ? AND status = 'open'
         ON CONFLICT (poll_id,email) DO UPDATE SET name = excluded.name, tz = excluded.tz, answers_json = excluded.answers_json,
           places_json = excluded.places_json, note = excluded.note, answered_at = excluded.answered_at`,
        pollId, email, res.name, res.tz, JSON.stringify(res.answers), JSON.stringify(res.places), res.note, now, now, pollId,
      )
    },
    async setCode(pollId, email, codeHash, expiresAt, now) {
      await q(
        `INSERT INTO poll_participants (poll_id,email,code_hash,code_expires_at,created_at) VALUES (?,?,?,?,?)
         ON CONFLICT (poll_id,email) DO UPDATE SET code_hash = excluded.code_hash, code_expires_at = excluded.code_expires_at, code_attempts = 0`,
        pollId, email, codeHash, expiresAt, now,
      ).run()
    },
    async redeemCode(pollId, email, codeHash, now) {
      // Count the attempt first, so parallel guesses cannot share one.
      const counted = await changed(
        'UPDATE poll_participants SET code_attempts = code_attempts + 1 WHERE poll_id = ? AND email = ? AND code_attempts < ? AND code_expires_at > ?',
        pollId, email, POLL_CODE_ATTEMPTS, now,
      )
      if (!counted) return false
      return changed('UPDATE poll_participants SET code_hash = NULL WHERE poll_id = ? AND email = ? AND code_hash = ?', pollId, email, codeHash)
    },
    async setTiers(pollId, tiers) {
      const entries = Object.entries(tiers)
      if (entries.length === 0) return
      await session.batch(entries.map(([email, tier]) => q('UPDATE poll_participants SET tier = ? WHERE poll_id = ? AND email = ?', tier, pollId, email)))
    },
    async claimBooking(pollId, now) {
      return changed(
        `UPDATE polls SET status = 'booking', booking_started_at = ?
         WHERE id = ? AND (status = 'open' OR (status = 'booking' AND booking_started_at < ?))`,
        now, pollId, now - STALE_BOOKING_MS,
      )
    },
    async finishBooking(pollId, bookingId) {
      // A booking that exists always wins over a caller who thinks it failed.
      const found = `COALESCE(?, (SELECT id FROM bookings WHERE poll_id = polls.id AND status = 'confirmed' LIMIT 1))`
      await q(
        `UPDATE polls SET status = CASE WHEN ${found} IS NULL THEN 'open' ELSE 'booked' END, booking_id = ${found}
         WHERE id = ? AND status IN ('booking','open')`,
        bookingId, bookingId, pollId,
      ).run()
    },
    async setScene(pollId, scene, photos) {
      await session.batch([
        q('UPDATE polls SET story = ?, show_guests = ? WHERE id = ?', scene.story, scene.showGuests ? 1 : 0, pollId),
        ...photos.map((p) => q('UPDATE poll_participants SET avatar_key = ? WHERE poll_id = ? AND email = ?', p.avatarKey, pollId, p.email)),
      ])
    },
    async close(pollId) {
      return changed(`UPDATE polls SET status = 'closed' WHERE id = ? AND status = 'open'`, pollId)
    },
  }
}
