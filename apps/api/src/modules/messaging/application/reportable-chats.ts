import { Inject, Injectable } from '@nestjs/common';
import type { ChatMessageKind, ChatSenderRole } from '@sernus/contracts';
import { CHAT_REPOSITORY, type ChatRepository } from './ports/chat.ports.js';

/** A chat message as Sernus reads it inside a report: who, the text, whether a photo, when. */
export interface ChatTranscriptLine {
  id: string;
  kind: ChatMessageKind;
  senderId: string | null;
  senderRole: ChatSenderRole | null;
  body: string | null;
  hasPhoto: boolean;
  sentAt: Date;
}

/** Most recent lines Sernus reads in a report (the newest; older ones aren't needed to judge it). */
const TRANSCRIPT_MAX = 200;

/**
 * Chats for reports (exported by MessagingModule, roadmap 13.1): read only. A customer reports a
 * thread they are in; Sernus reads it only inside a report (chats are visible only there).
 */
@Injectable()
export class ReportableChats {
  constructor(@Inject(CHAT_REPOSITORY) private readonly chats: ChatRepository) {}

  thread(threadId: string): Promise<{ id: string; customerId: string; orgId: string } | null> {
    return this.chats.thread(threadId);
  }

  /** The thread of a customer and business, if they ever wrote (a booking's report reads it). */
  async threadOf(customerId: string, orgId: string): Promise<string | null> {
    const [found] = await this.chats.threads({ customerId, orgId, limit: 1 });
    return found?.id ?? null;
  }

  /** The newest lines, oldest first. */
  async transcript(threadId: string): Promise<ChatTranscriptLine[]> {
    const rows = await this.chats.messages({ conversationId: threadId, limit: TRANSCRIPT_MAX, upTo: null, until: null });
    return rows.slice(-TRANSCRIPT_MAX).map((m) => ({ id: m.id, kind: m.kind, senderId: m.senderId, senderRole: m.senderRole, body: m.body, hasPhoto: m.mediaId !== null, sentAt: m.sentAt }));
  }
}
