import { Inject, Injectable } from '@nestjs/common';
import { rooms, SocketEvent, type ChatMessage } from '@sernus/contracts';
import { REALTIME, type Realtime } from '../../../shared/application/realtime.port.js';
import { CHAT_PEOPLE, CHAT_REPOSITORY, type ChatPeople, type ChatRepository, type ThreadRow } from './ports/chat.ports.js';

/**
 * Sends a saved message on the socket (`message.sent`): to the customer, the business's Owner and
 * Admins (`org:{id}`) and the operators in the thread now; `also` adds someone (an operator who
 * just left gets their own leaving line), each only while still in the team (a removed member's
 * leaving line comes a moment later from the worker). A missed one is fetched with `after` on reconnect.
 */
@Injectable()
export class ChatDelivery {
  constructor(
    @Inject(CHAT_REPOSITORY) private readonly chats: ChatRepository,
    @Inject(REALTIME) private readonly realtime: Realtime,
    @Inject(CHAT_PEOPLE) private readonly people: ChatPeople,
  ) {}

  async deliver(thread: ThreadRow, message: ChatMessage, also: readonly string[] = []): Promise<void> {
    const operators = (await this.chats.periods(thread.id)).filter((p) => p.leftAt === null).map((p) => p.userId);
    const candidates = [...new Set([...operators, ...also])];
    const inTeam = await Promise.all(candidates.map(async (id) => (await this.people.memberIdOf(thread.orgId, id)) !== null));
    const users = candidates.filter((_, i) => inTeam[i]);
    this.realtime.emit([rooms.user(thread.customerId), rooms.org(thread.orgId), ...users.map(rooms.user)], SocketEvent.MessageSent, message);
  }
}
