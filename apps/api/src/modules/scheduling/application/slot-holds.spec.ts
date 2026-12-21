import { describe, expect, it } from 'vitest';
import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { FakeUnitOfWork, InMemoryScheduleSource, InMemorySlotHolds, NoCommitments } from '../../../../test/fakes/scheduling.fakes.js';
import { AvailabilityService } from './availability.service.js';
import { ScheduleSources } from './ports/schedule-source.js';
import { SlotHolds } from './slot-holds.service.js';

const ORG = 'org-a';
/** Thursday 2026-12-17 09:00 in Jakarta. */
const NOW = new Date('2026-12-17T02:00:00.000Z');
const weekdays = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, opensMinute: 8 * 60, closesMinute: 17 * 60 }));
/** Friday 18 Dec at hh:mm in Jakarta. */
const fri = (hhmm: string) => new Date(`2026-12-18T${hhmm}:00+07:00`);

const setup = (jobTakers = ['ana']) => {
  const source = new InMemoryScheduleSource();
  source.businesses.set(ORG, { orgId: ORG, timeZone: 'Asia/Jakarta', hours: weekdays, jobTakers });
  const sources = new ScheduleSources();
  sources.use(source);
  const clock = new FakeClock(NOW);
  const commitments = new NoCommitments();
  const holds = new InMemorySlotHolds();
  const uow = new FakeUnitOfWork();
  return {
    source,
    commitments,
    holds,
    uow,
    clock,
    slotHolds: new SlotHolds(sources, commitments, holds, uow, clock),
    availability: new AvailabilityService(sources, commitments, holds, clock),
  };
};

describe('Holding a booking’s slot (roadmap 5.4)', () => {
  it('holds a free slot under the business’s lock, in a unit of work, and raises SlotHeld', async () => {
    const s = setup();
    expect(await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 2 })).toBe('held');
    expect(s.uow.runs).toBe(1);
    expect(s.holds.locks).toEqual([ORG]);
    expect(s.holds.rows).toEqual([expect.objectContaining({ bookingId: 'b1', start: fri('10:00'), end: fri('12:00'), allDay: false, heldAt: NOW, releasedAt: null })]);
    expect(s.holds.events.map((e) => e.type)).toEqual(['SlotHeld']);
  });

  it('the last free person taken: a second booking at that time is told it was just taken', async () => {
    const s = setup();
    await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 1 });
    expect(await s.slotHolds.hold({ bookingId: 'b2', orgId: ORG, start: fri('10:00'), hours: 1 })).toBe('taken');
    expect(await s.slotHolds.hold({ bookingId: 'b3', orgId: ORG, start: fri('14:00'), hours: 1 })).toBe('held');
  });

  it('holds shrink the free slots customers see; releasing gives them back', async () => {
    const s = setup();
    const before = (await s.availability.daysFor(ORG, { from: '2026-12-18', days: 1 }))!.days[0]!.slots.map((x) => x.time);
    await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 1 });
    const held = (await s.availability.daysFor(ORG, { from: '2026-12-18', days: 1 }))!.days[0]!.slots.map((x) => x.time);
    expect(held).toEqual(['08:00', '12:00', '13:00', '14:00', '15:00', '16:00']);
    expect(await s.slotHolds.release('b1', 'declined')).toBe(true);
    expect((await s.availability.daysFor(ORG, { from: '2026-12-18', days: 1 }))!.days[0]!.slots.map((x) => x.time)).toEqual(before);
    expect(s.holds.events.map((e) => e.type)).toEqual(['SlotHeld', 'SlotReleased']);
  });

  it('the booking form asks for a booking’s length: only starts someone can cover for all of it', async () => {
    const s = setup();
    s.commitments.jobs.push({ orgId: ORG, jobId: 'j1', memberId: 'ana', start: fri('14:00'), end: fri('15:00'), allDay: false });
    const times = (await s.availability.daysFor(ORG, { from: '2026-12-18', days: 1, hours: 3 }))!.days[0]!.slots.map((x) => x.time);
    expect(times).toEqual(['08:00', '09:00', '10:00', '16:00']);
  });

  it('not offered: a time off the grid, too soon, a closed day, an unknown business or a silly length', async () => {
    const s = setup();
    expect(await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:30'), hours: 1 })).toBe('not_offered');
    expect(await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: new Date('2026-12-17T10:00:00+07:00'), hours: 1 })).toBe('not_offered');
    s.source.closed.push({ orgId: ORG, date: '2026-12-18', reason: null });
    expect(await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 1 })).toBe('not_offered');
    expect(await s.slotHolds.hold({ bookingId: 'b1', orgId: 'nobody', start: fri('10:00'), hours: 1 })).toBe('not_offered');
    expect(await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: new Date('2026-12-21T10:00:00+07:00'), hours: 0 })).toBe('not_offered');
    expect(await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: new Date('2026-12-21T10:00:00+07:00'), hours: 25 })).toBe('not_offered');
    expect(s.holds.rows).toEqual([]);
  });

  it('a full day holds the business’s whole calendar day, someone free all day', async () => {
    const s = setup();
    expect(await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, date: '2026-12-18', allDay: true })).toBe('held');
    expect(s.holds.rows[0]).toMatchObject({ start: new Date('2026-12-18T00:00:00+07:00'), end: new Date('2026-12-19T00:00:00+07:00'), allDay: true });
    expect(await s.slotHolds.hold({ bookingId: 'b2', orgId: ORG, start: fri('16:00'), hours: 1 })).toBe('taken');
  });

  it('a retry for the same booking and time is held once; another time needs a release first', async () => {
    const s = setup(['ana', 'budi']);
    await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 1 });
    expect(await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 1 })).toBe('held');
    expect(s.holds.rows).toHaveLength(1);
    await expect(s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('13:00'), hours: 1 })).rejects.toThrow(/release/);
  });

  it('releasing twice, or a booking without a hold, changes nothing', async () => {
    const s = setup();
    await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 1 });
    expect(await s.slotHolds.release('b1', 'cancelled')).toBe(true);
    expect(await s.slotHolds.release('b1', 'auto_cancelled')).toBe(false);
    expect(await s.slotHolds.release('nobody', 'cancelled')).toBe(false);
    expect(s.holds.rows[0]).toMatchObject({ releaseReason: 'cancelled' });
  });
});

describe('Would a team change leave held bookings with nobody? (decided 2026-12-13)', () => {
  it('names the bookings a day off or losing a member would leave without anyone', async () => {
    const s = setup(['ana', 'budi']);
    await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 1 });
    await s.slotHolds.hold({ bookingId: 'b2', orgId: ORG, start: fri('10:00'), hours: 1 });
    expect(await s.availability.strandedBy(ORG, { withoutMembers: ['ana'] })).toEqual(['b2']);
    expect(await s.availability.strandedBy(ORG, { daysOff: [{ memberId: 'budi', date: '2026-12-18' }] })).toEqual(['b2']);
    expect(await s.availability.strandedBy(ORG, { daysOff: [{ memberId: 'budi', date: '2026-12-21' }] })).toEqual([]);
  });

  it('a released or past hold doesn’t count; an unknown business has nothing to strand', async () => {
    const s = setup(['ana']);
    await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 1 });
    await s.slotHolds.release('b1', 'cancelled');
    expect(await s.availability.strandedBy(ORG, { withoutMembers: ['ana'] })).toEqual([]);
    await s.slotHolds.hold({ bookingId: 'b2', orgId: ORG, start: fri('10:00'), hours: 1 });
    s.clock.set(new Date('2026-12-18T05:00:00.000Z'));
    expect(await s.availability.strandedBy(ORG, { withoutMembers: ['ana'] })).toEqual([]);
    expect(await s.availability.strandedBy('nobody', { withoutMembers: ['ana'] })).toEqual([]);
  });
});

describe('Assigning a held booking to a member (roadmap 6.4)', () => {
  it('pins the hold to a free member who takes jobs: it becomes their job and they are busy then', async () => {
    const s = setup(['ana', 'budi']);
    await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 1 });
    expect(await s.slotHolds.assign('b1', 'ana')).toEqual({ result: 'assigned', previousMemberId: null });
    expect(s.holds.locks).toEqual([ORG, ORG]);
    expect(s.holds.rows[0]).toMatchObject({ bookingId: 'b1', memberId: 'ana' });
    const pick = await s.availability.candidates(ORG, { start: fri('10:00'), end: fri('11:00') });
    expect(pick!.map((c) => [c.memberId, c.conflicts])).toEqual([
      ['ana', ['overlap']],
      ['budi', []],
    ]);
    // Still one booking at 10:00: Budi keeps 10:00 free for customers.
    expect((await s.availability.daysFor(ORG, { from: '2026-12-18', days: 1 }))!.days[0]!.slots.map((x) => x.time)).toContain('10:00');
  });

  it('refuses a member who can’t take it then, or who doesn’t take jobs; nothing changes', async () => {
    const s = setup(['ana', 'budi']);
    s.commitments.jobs.push({ orgId: ORG, jobId: 'j1', memberId: 'ana', start: fri('09:00'), end: fri('10:00'), allDay: false });
    await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 1 });
    expect(await s.slotHolds.assign('b1', 'ana')).toEqual({ result: 'unavailable', conflicts: ['travel_gap'] });
    expect(await s.slotHolds.assign('b1', 'citra')).toEqual({ result: 'not_job_taker' });
    expect(await s.slotHolds.assign('nope', 'budi')).toEqual({ result: 'no_hold' });
    expect(s.holds.rows[0]!.memberId).toBeNull();
  });

  it('reassigning: the job doesn’t count against whoever has it, and the previous member is named', async () => {
    const s = setup(['ana', 'budi']);
    await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 1 });
    await s.slotHolds.assign('b1', 'ana');
    const pick = await s.availability.candidates(ORG, { start: fri('10:00'), end: fri('11:00'), jobId: 'b1' });
    expect(pick!.every((c) => c.available)).toBe(true);
    expect(await s.slotHolds.assign('b1', 'budi')).toEqual({ result: 'assigned', previousMemberId: 'ana' });
    expect(s.holds.rows[0]!.memberId).toBe('budi');
  });

  it('refuses a pin that would leave another held booking with nobody free', async () => {
    const s = setup(['ana', 'budi']);
    // Budi's job 09:00–10:00 leaves only Ana for 10:00; Ana can't do 10:00 and 11:00 back to back.
    s.commitments.jobs.push({ orgId: ORG, jobId: 'j1', memberId: 'budi', start: fri('09:00'), end: fri('10:00'), allDay: false });
    await s.slotHolds.hold({ bookingId: 'b10', orgId: ORG, start: fri('10:00'), hours: 1 });
    expect(await s.slotHolds.hold({ bookingId: 'b11', orgId: ORG, start: fri('11:00'), hours: 1 })).toBe('held');
    expect(await s.slotHolds.assign('b11', 'ana')).toEqual({ result: 'stranded', bookingIds: ['b10'] });
    expect(await s.slotHolds.assign('b11', 'budi')).toEqual({ result: 'assigned', previousMemberId: null });
  });

  it('members’ jobs for the team schedule and days off come from assigned holds', async () => {
    const s = setup(['ana', 'budi']);
    await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 2 });
    await s.slotHolds.hold({ bookingId: 'b2', orgId: ORG, start: fri('14:00'), hours: 1 });
    await s.slotHolds.assign('b1', 'ana');
    expect(await s.availability.jobsOn(ORG, ['ana', 'budi'], '2026-12-18', 'Asia/Jakarta')).toEqual([
      { jobId: 'b1', memberId: 'ana', start: fri('10:00'), end: fri('12:00'), allDay: false },
    ]);
    expect(await s.availability.datesWithJobs(ORG, 'ana', ['2026-12-18', '2026-12-19'], 'Asia/Jakarta')).toEqual(['2026-12-18']);
    expect(await s.availability.datesWithJobs(ORG, 'budi', ['2026-12-18'], 'Asia/Jakarta')).toEqual([]);
  });
});

describe('Moving a booking’s slot (roadmap 6.6: reschedule)', () => {
  const slotTimes = async (s: ReturnType<typeof setup>) => (await s.availability.daysFor(ORG, { from: '2026-12-18', days: 1 }))!.days[0]!.slots.map((x) => x.time);

  it('check: is a new time offered and free, the booking’s own hold not counting against it', async () => {
    const s = setup(['ana']);
    await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 1 });
    await s.slotHolds.hold({ bookingId: 'b2', orgId: ORG, start: fri('14:00'), hours: 1 });
    expect(await s.slotHolds.check('b1', { start: fri('11:00'), hours: 1 })).toBe('free');
    expect(await s.slotHolds.check('b1', { start: fri('10:00'), hours: 2 })).toBe('free');
    expect(await s.slotHolds.check('b1', { start: fri('14:00'), hours: 1 })).toBe('taken');
    expect(await s.slotHolds.check('b1', { start: fri('10:30'), hours: 1 })).toBe('not_offered');
    expect(await s.slotHolds.check('nope', { start: fri('11:00'), hours: 1 })).toBe('no_hold');
    expect(s.holds.locks).toEqual([ORG, ORG]);
  });

  it('move (Pending): the hold takes the new time under the lock and the old one reopens', async () => {
    const s = setup(['ana']);
    await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 1 });
    expect(await s.slotHolds.move('b1', { start: fri('15:00'), hours: 1 })).toEqual({ result: 'moved' });
    expect(s.holds.rows).toHaveLength(1);
    expect(s.holds.rows[0]).toMatchObject({ bookingId: 'b1', start: fri('15:00'), end: fri('16:00'), memberId: null, releasedAt: null });
    expect(s.holds.locks.at(-1)).toBe(ORG);
    expect(await slotTimes(s)).toContain('10:00');
    expect(await slotTimes(s)).not.toContain('15:00');
  });

  it('move refuses a time taken or not offered; nothing changes', async () => {
    const s = setup(['ana']);
    await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 1 });
    await s.slotHolds.hold({ bookingId: 'b2', orgId: ORG, start: fri('14:00'), hours: 1 });
    expect(await s.slotHolds.move('b1', { start: fri('14:00'), hours: 1 })).toEqual({ result: 'taken' });
    expect(await s.slotHolds.move('b1', { start: fri('16:30'), hours: 1 })).toEqual({ result: 'not_offered' });
    expect(await s.slotHolds.move('nope', { start: fri('11:00'), hours: 1 })).toEqual({ result: 'no_hold' });
    expect(s.holds.rows.find((r) => r.bookingId === 'b1')).toMatchObject({ start: fri('10:00') });
  });

  it('move with an operator (accepting a Booked booking’s new time): they must be free then; the hold becomes theirs', async () => {
    const s = setup(['ana', 'budi']);
    await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 1 });
    await s.slotHolds.assign('b1', 'ana');
    s.commitments.jobs.push({ orgId: ORG, jobId: 'j1', memberId: 'budi', start: fri('13:00'), end: fri('14:00'), allDay: false });
    expect(await s.slotHolds.move('b1', { start: fri('14:00'), hours: 1 }, 'budi')).toEqual({ result: 'unavailable', conflicts: ['travel_gap'] });
    expect(await s.slotHolds.move('b1', { start: fri('15:00'), hours: 1 }, 'citra')).toEqual({ result: 'not_job_taker' });
    expect(s.holds.rows[0]).toMatchObject({ start: fri('10:00'), memberId: 'ana' });
    // Ana's own job at 10:00 doesn't count against her moving it to 11:00.
    expect(await s.slotHolds.move('b1', { start: fri('11:00'), hours: 1 }, 'ana')).toEqual({ result: 'moved' });
    expect(await s.slotHolds.move('b1', { start: fri('15:00'), hours: 1 }, 'budi')).toEqual({ result: 'moved' });
    expect(s.holds.rows[0]).toMatchObject({ start: fri('15:00'), end: fri('16:00'), memberId: 'budi' });
  });

  it('move with an operator refuses leaving another held booking with nobody', async () => {
    const s = setup(['ana', 'budi']);
    s.commitments.jobs.push({ orgId: ORG, jobId: 'j1', memberId: 'budi', start: fri('09:00'), end: fri('10:00'), allDay: false });
    await s.slotHolds.hold({ bookingId: 'b10', orgId: ORG, start: fri('10:00'), hours: 1 });
    await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('14:00'), hours: 1 });
    await s.slotHolds.assign('b1', 'budi');
    expect(await s.slotHolds.move('b1', { start: fri('11:00'), hours: 1 }, 'ana')).toEqual({ result: 'stranded', bookingIds: ['b10'] });
  });

  it('check for a Booked booking: free when anyone could do the new time (accepting picks who), its own job not counting', async () => {
    const s = setup(['ana', 'budi']);
    await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 1 });
    await s.slotHolds.assign('b1', 'ana');
    s.commitments.jobs.push({ orgId: ORG, jobId: 'j1', memberId: 'ana', start: fri('13:00'), end: fri('14:00'), allDay: false });
    expect(await s.slotHolds.check('b1', { start: fri('13:00'), hours: 1 })).toBe('free');
    s.commitments.jobs.push({ orgId: ORG, jobId: 'j2', memberId: 'budi', start: fri('13:00'), end: fri('14:00'), allDay: false });
    expect(await s.slotHolds.check('b1', { start: fri('13:00'), hours: 1 })).toBe('taken');
    // Only Ana: her own 10:00 job doesn't keep her from 11:00.
    const solo = setup(['ana']);
    await solo.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 1 });
    await solo.slotHolds.assign('b1', 'ana');
    expect(await solo.slotHolds.check('b1', { start: fri('11:00'), hours: 1 })).toBe('free');
  });

  it('move without a member keeps an assigned hold with its member, who must be free then', async () => {
    const s = setup(['ana', 'budi']);
    await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 1 });
    await s.slotHolds.assign('b1', 'ana');
    s.commitments.jobs.push({ orgId: ORG, jobId: 'j1', memberId: 'ana', start: fri('13:00'), end: fri('14:00'), allDay: false });
    expect(await s.slotHolds.move('b1', { start: fri('13:00'), hours: 1 })).toEqual({ result: 'unavailable', conflicts: ['overlap'] });
    expect(await s.slotHolds.move('b1', { start: fri('15:00'), hours: 1 })).toEqual({ result: 'moved' });
    expect(s.holds.rows[0]).toMatchObject({ start: fri('15:00'), memberId: 'ana' });
  });

  it('a full-day booking moves to another date', async () => {
    const s = setup(['ana']);
    await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, date: '2026-12-18', allDay: true });
    expect(await s.slotHolds.check('b1', { date: '2026-12-21', allDay: true })).toBe('free');
    expect(await s.slotHolds.move('b1', { date: '2026-12-21', allDay: true })).toEqual({ result: 'moved' });
    expect(s.holds.rows[0]).toMatchObject({ start: new Date('2026-12-21T00:00:00+07:00'), allDay: true });
    expect(await s.slotHolds.check('b1', { date: '2026-12-19', allDay: true })).toBe('not_offered');
  });
});

describe('Holding a quote’s days (roadmap 12.3)', () => {
  /** A day of the quote: the provider's own times, any day (not the booking form's grid or horizon). */
  const day = (date: string, from = '08:00', to = '17:00') => ({ date, start: new Date(`${date}T${from}:00+07:00`), end: new Date(`${date}T${to}:00+07:00`) });

  it('holds each day under the business’s lock in one unit of work, outside opening hours and past 30 days too', async () => {
    const s = setup();
    const days = [day('2026-12-19', '06:00', '22:00'), day('2027-03-01')];
    expect(await s.slotHolds.holdDays('q1', ORG, days)).toEqual({ result: 'held' });
    expect(s.uow.runs).toBe(1);
    expect(s.holds.locks).toEqual([ORG]);
    expect(s.holds.rows.map((h) => [h.bookingId, h.start, h.end, h.allDay])).toEqual(days.map((d) => ['q1', d.start, d.end, false]));
    expect(await s.slotHolds.holdDays('q1', ORG, days)).toEqual({ result: 'held' });
    expect(s.holds.rows).toHaveLength(2);
  });

  it('a day nobody who takes jobs is free (a job, a day off, another hold) is taken: names those days, holds nothing', async () => {
    const s = setup(['ana']);
    s.commitments.jobs.push({ orgId: ORG, jobId: 'j1', memberId: 'ana', start: fri('10:00'), end: fri('11:00'), allDay: false });
    s.source.off.push({ orgId: ORG, memberId: 'ana', date: '2026-12-21' });
    await s.slotHolds.holdDays('q0', ORG, [day('2026-12-22')]);
    const result = await s.slotHolds.holdDays('q1', ORG, [day('2026-12-18'), day('2026-12-21'), day('2026-12-22'), day('2026-12-23')]);
    expect(result).toEqual({ result: 'taken', dates: ['2026-12-18', '2026-12-21', '2026-12-22'] });
    expect(s.holds.rows.filter((h) => h.bookingId === 'q1')).toEqual([]);
    expect(await s.slotHolds.holdDays('q1', 'nobody', [day('2026-12-23')])).toEqual({ result: 'not_offered' });
  });

  it('held days shrink the free slots; releasing the booking reopens every day', async () => {
    const s = setup(['ana']);
    await s.slotHolds.holdDays('q1', ORG, [day('2026-12-18'), day('2026-12-21')]);
    expect(await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 1 })).toBe('taken');
    expect(await s.slotHolds.release('q1', 'cancelled')).toBe(true);
    expect(s.holds.rows.every((h) => h.releasedAt)).toBe(true);
    expect(s.holds.events.filter((e) => e.type === 'SlotReleased')).toHaveLength(2);
    expect(await s.slotHolds.hold({ bookingId: 'b1', orgId: ORG, start: fri('10:00'), hours: 1 })).toBe('held');
  });
});

describe('A quote job’s person in charge (roadmap 12.4)', () => {
  const day = (date: string, from = '08:00', to = '17:00') => ({ date, start: new Date(`${date}T${from}:00+07:00`), end: new Date(`${date}T${to}:00+07:00`) });
  const threeDays = [day('2026-12-18'), day('2026-12-21'), day('2026-12-22')];

  it('pins every day still to come to a member free on all of them, in one go under the business’s lock', async () => {
    const s = setup(['ana', 'budi']);
    await s.slotHolds.holdDays('q1', ORG, threeDays);
    expect(await s.slotHolds.assignDays('q1', 'ana')).toEqual({ result: 'assigned', previousMemberId: null });
    expect(s.holds.locks.at(-1)).toBe(ORG);
    expect(s.holds.rows.map((h) => h.memberId)).toEqual(['ana', 'ana', 'ana']);
    // Ana is busy on those days now; Budi still takes customers there.
    expect((await s.availability.candidates(ORG, { start: fri('10:00'), end: fri('11:00') }))!.map((c) => [c.memberId, c.available])).toEqual([
      ['ana', false],
      ['budi', true],
    ]);
  });

  it('a change mid-job moves only the days still to come; the days done stay with who did them', async () => {
    const s = setup(['ana', 'budi']);
    await s.slotHolds.holdDays('q1', ORG, threeDays);
    await s.slotHolds.assignDays('q1', 'ana');
    s.clock.set(new Date('2026-12-21T12:00:00+07:00'));
    expect(await s.slotHolds.assignDays('q1', 'budi')).toEqual({ result: 'assigned', previousMemberId: 'ana' });
    expect(s.holds.rows.map((h) => h.memberId)).toEqual(['ana', 'budi', 'budi']);
  });

  it('refuses a member with a clash on any day still to come and names those days; nothing changes', async () => {
    const s = setup(['ana', 'budi']);
    s.commitments.jobs.push({ orgId: ORG, jobId: 'j1', memberId: 'ana', start: new Date('2026-12-21T10:00:00+07:00'), end: new Date('2026-12-21T11:00:00+07:00'), allDay: false });
    s.source.off.push({ orgId: ORG, memberId: 'ana', date: '2026-12-22' });
    await s.slotHolds.holdDays('q1', ORG, threeDays);
    expect(await s.slotHolds.assignDays('q1', 'ana')).toEqual({ result: 'unavailable', conflicts: ['overlap', 'on_leave'], dates: ['2026-12-21', '2026-12-22'] });
    expect(await s.slotHolds.assignDays('q1', 'citra')).toEqual({ result: 'not_job_taker' });
    expect(await s.slotHolds.assignDays('nope', 'ana')).toEqual({ result: 'no_hold' });
    expect(s.holds.rows.every((h) => h.memberId === null)).toBe(true);
  });

  it('the job’s own days never count against whoever has it', async () => {
    const s = setup(['ana']);
    await s.slotHolds.holdDays('q1', ORG, threeDays);
    await s.slotHolds.assignDays('q1', 'ana');
    expect(await s.slotHolds.assignDays('q1', 'ana')).toEqual({ result: 'assigned', previousMemberId: 'ana' });
  });

  it('refuses a pin that would leave another held booking with nobody free', async () => {
    const s = setup(['ana', 'budi']);
    // Budi's job until 10:30 leaves only Ana for b10 at 10:00, and only Budi for the quote day from 11:30.
    s.commitments.jobs.push({ orgId: ORG, jobId: 'j1', memberId: 'budi', start: fri('09:00'), end: fri('10:30'), allDay: false });
    expect(await s.slotHolds.hold({ bookingId: 'b10', orgId: ORG, start: fri('10:00'), hours: 1 })).toBe('held');
    expect(await s.slotHolds.holdDays('q1', ORG, [day('2026-12-18', '11:30', '17:00')])).toEqual({ result: 'held' });
    expect(await s.slotHolds.assignDays('q1', 'ana')).toEqual({ result: 'stranded', bookingIds: ['b10'] });
    expect(await s.slotHolds.assignDays('q1', 'budi')).toEqual({ result: 'assigned', previousMemberId: null });
  });

  it('moving the PIC frees the one giving it up: another held booking only they can take still has someone', async () => {
    const s = setup(['ana', 'budi']);
    await s.slotHolds.holdDays('q1', ORG, [day('2026-12-18')]);
    await s.slotHolds.assignDays('q1', 'ana');
    // Budi is the only one free for b10 while Ana has the quote day; once Budi has it, Ana takes b10.
    expect(await s.slotHolds.hold({ bookingId: 'b10', orgId: ORG, start: fri('10:00'), hours: 1 })).toBe('held');
    expect(await s.slotHolds.assignDays('q1', 'budi')).toEqual({ result: 'assigned', previousMemberId: 'ana' });
  });

  it('the PIC picker: everyone who takes jobs, free on every day still to come or which days clash and why', async () => {
    const s = setup(['ana', 'budi']);
    s.commitments.jobs.push({ orgId: ORG, jobId: 'j1', memberId: 'ana', start: new Date('2026-12-21T10:00:00+07:00'), end: new Date('2026-12-21T11:00:00+07:00'), allDay: false });
    s.commitments.jobs.push({ orgId: ORG, jobId: 'j2', memberId: 'budi', start: new Date('2026-12-22T19:00:00+07:00'), end: new Date('2026-12-22T20:00:00+07:00'), allDay: false });
    await s.slotHolds.holdDays('q1', ORG, threeDays);
    expect(await s.availability.dayCandidates(ORG, 'q1')).toEqual([
      { memberId: 'ana', available: false, conflicts: ['overlap'], conflictDates: ['2026-12-21'], otherJobsThatDay: 1 },
      { memberId: 'budi', available: true, conflicts: [], conflictDates: [], otherJobsThatDay: 1 },
    ]);
    expect(await s.availability.dayCandidates(ORG, 'nope')).toBeNull();
  });
});
