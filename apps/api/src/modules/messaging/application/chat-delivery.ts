import { Inject, Injectable } from '@nestjs/common';
import { rooms, SocketEvent, type ChatMessage } from '@sernus/contracts';
import { REALTIME, type Realtime } from '../../../shared/application/realtime.port.js';
import { CHAT_REPOSITORY, type ChatRepository, type ThreadRow } from './ports/chat.ports.js';

/**
 * Sends a saved message on the socket (`message.sent`): to the customer, the business's Owner and
 * Admins (`org:{id}`) and the operators in the thread now; `also` adds someone (an operator who
 * just left gets their own leaving line). A missed one is fetched with `after` on reconnect.
 */
@Injectable()
export class ChatDelivery {
  constructor(
    @Inject(CHAT_REPOSITORY) private readonly chats: ChatRepository,
    @Inject(REALTIME) private readonly realtime: Realtime,
  ) {}

  async deliver(thread: ThreadRow, message: ChatMessage, also: readonly string[] = []): Promise<void> {
    const operators = (await this.chats.periods(thread.id)).filter((p) => p.leftAt === null).map((p) => p.userId);
    const users = [...new Set([...operators, ...also])];
    this.realtime.emit([rooms.user(thread.customerId), rooms.org(thread.orgId), ...users.map(rooms.user)], SocketEvent.MessageSent, message);
  }
}
