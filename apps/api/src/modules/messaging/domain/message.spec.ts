import { describe, expect, it } from 'vitest';
import { NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { bookingCard, operatorLine, statusLine, writeMessage } from './message.js';

const thread = { id: 'thread', orgId: 'org', customerId: 'cust' };
const now = new Date('2026-12-20T01:00:00Z');
const asCustomer = { role: 'customer' as const, canSend: true, readUntil: null, readUpTo: null };
const codeOf = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return e instanceof RuleViolationError ? e.code : (e as Error).constructor.name;
  }
  return 'no error';
};

describe('writing a message', () => {
  it('a text message names its sender and role and announces MessageSent with ids only', () => {
    const { message, event } = writeMessage({ id: 'm1', thread, senderId: 'cust', access: asCustomer, request: { kind: 'text', body: 'Halo', confirmContact: false }, now });
    expect(message).toEqual({
      id: 'm1',
      conversationId: 'thread',
      kind: 'text',
      senderId: 'cust',
      senderRole: 'customer',
      body: 'Halo',
      mediaId: null,
      bookingId: null,
      line: null,
      sourceKey: null,
      sentAt: now,
    });
    expect(event).toEqual({
      type: 'MessageSent',
      occurredAt: now,
      payload: { messageId: 'm1', conversationId: 'thread', orgId: 'org', customerId: 'cust', senderId: 'cust', senderRole: 'customer', kind: 'text' },
    });
  });

  it('a photo keeps its upload and caption', () => {
    const { message } = writeMessage({ id: 'm1', thread, senderId: 'cust', access: asCustomer, request: { kind: 'photo', mediaId: 'f1', body: null, confirmContact: false }, now });
    expect(message).toMatchObject({ kind: 'photo', mediaId: 'f1', body: null });
  });

  it('no access is not found; read only is refused', () => {
    expect(codeOf(() => writeMessage({ id: 'm1', thread, senderId: 'x', access: null, request: { kind: 'text', body: 'Hi', confirmContact: false }, now }))).toBe(NotFoundError.name);
    const left = { role: 'operator' as const, canSend: false, readUntil: now, readUpTo: 'm0' };
    expect(codeOf(() => writeMessage({ id: 'm1', thread, senderId: 'op', access: left, request: { kind: 'text', body: 'Hi', confirmContact: false }, now }))).toBe('CHAT_READ_ONLY');
  });

  it('contact details need the sender to confirm, in a text or a caption', () => {
    const text = { kind: 'text' as const, body: 'WA saya 0812 3456 7890', confirmContact: false };
    expect(codeOf(() => writeMessage({ id: 'm1', thread, senderId: 'cust', access: asCustomer, request: text, now }))).toBe('CONTACT_DETAILS');
    expect(codeOf(() => writeMessage({ id: 'm1', thread, senderId: 'cust', access: asCustomer, request: { ...text, confirmContact: true }, now }))).toBe('no error');
    const photo = { kind: 'photo' as const, mediaId: 'f1', body: 'wa.me/62812', confirmContact: false };
    expect(codeOf(() => writeMessage({ id: 'm1', thread, senderId: 'cust', access: asCustomer, request: photo, now }))).toBe('CONTACT_DETAILS');
  });
});

describe('automatic messages', () => {
  it('a booking card, once per booking', () => {
    expect(bookingCard({ id: 'm1', conversationId: 'thread', bookingId: 'b1', now })).toMatchObject({ kind: 'booking_card', bookingId: 'b1', senderId: null, sourceKey: 'card:b1' });
  });

  it('a status line per status change, with who moved it', () => {
    expect(statusLine({ id: 'm1', conversationId: 'thread', bookingId: 'b1', changeId: 'c1', to: 'on_the_way', actorKind: 'member', actorId: 'op', now })).toMatchObject({
      kind: 'status',
      bookingId: 'b1',
      line: { event: 'booking_status', bookingId: 'b1', to: 'on_the_way', actorKind: 'member', userId: 'op' },
      sourceKey: 'status:c1',
    });
  });

  it('joined and left lines, once per assignment', () => {
    expect(operatorLine({ id: 'm1', conversationId: 'thread', bookingId: 'b1', assignmentId: 'a1', userId: 'op', event: 'operator_joined', now })).toMatchObject({
      kind: 'status',
      line: { event: 'operator_joined', bookingId: 'b1', to: null, actorKind: null, userId: 'op' },
      sourceKey: 'operator_joined:a1',
    });
    expect(operatorLine({ id: 'm2', conversationId: 'thread', bookingId: 'b1', assignmentId: 'a1', userId: 'op', event: 'operator_left', now }).sourceKey).toBe('operator_left:a1');
  });
});
