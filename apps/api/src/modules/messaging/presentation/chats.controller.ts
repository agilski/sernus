import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ChatMessage, ChatMessagePage, ChatMessagesQuery, ChatThread, ChatThreadPage, ChatThreadsQuery, ChatUnread, Id, MarkChatReadRequest, OpenChatRequest, SendMessageRequest } from '@sernus/contracts';
import { AccountKind, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { CurrentMember, MemberRoute, type Member } from '../../../shared/presentation/member.js';
import { Chats } from '../application/chats.js';
import type { ChatViewer } from '../domain/chat-access.js';

const LIST = 'Threads with at least one message, latest activity first. Pass `nextCursor` back as `cursor` for the next page.';
const MESSAGES = 'Oldest first. No `before`/`after`: the newest page (`hasMore`: older ones exist). `before` an id: older ones. `after` an id: newer ones, to catch up after a dropped socket (`hasMore`: more to fetch).';
const SEND =
  'Text or a photo (upload it first with purpose `chat_photo`). The message comes back and goes to everyone in the thread on the socket (`message.sent`). 422 CONTACT_DETAILS: it has a phone number or WhatsApp link; ask the sender, then send again with `confirmContact: true`. 422 CHAT_READ_ONLY: an operator whose job ended or moved.';
const NOT_FOUND = 'No such chat, or not one this account may read';
const UNREAD = 'Threads with a message from someone else after this account’s own last read (automatic lines don’t count). For the Chat tab’s dot.';
const READ =
  'Marks the chat read for this account up to a message (send the newest one shown). Only ever moves forward; nobody else sees it (no read receipts). 404 when the message isn’t one this account may read in this chat.';

const asCustomer = (user: AuthUser): ChatViewer => ({ userId: user.userId, member: null });
const asMember = (member: Member): ChatViewer => ({ userId: member.userId, member: { orgId: member.orgId, role: member.role } });

/** Chat for customers (C07): one thread per provider business. */
@ApiTags('chat')
@ApiBearerAuth()
@Controller('chats')
export class CustomerChatsController {
  constructor(private readonly chats: Chats) {}

  @ApiOperation({ summary: 'Ask a question: open my chat with a provider (customers)', description: 'The same thread every time; made the first time.' })
  @Post()
  @HttpCode(200)
  @AccountKind('customer')
  @ApiResponse({ status: 200, description: 'The thread', standardSchema: ChatThread })
  @ApiResponse({ status: 404, description: 'No such provider, or not live' })
  open(@CurrentUser() user: AuthUser, @Body({ schema: OpenChatRequest }) body: OpenChatRequest): Promise<ChatThread> {
    return this.chats.open(asCustomer(user), body.orgId);
  }

  @ApiOperation({ summary: 'My chats, latest first (customers)', description: LIST })
  @Get()
  @AccountKind('customer')
  @ApiResponse({ status: 200, description: 'One page of threads', standardSchema: ChatThreadPage })
  @ApiResponse({ status: 422, description: 'INVALID_CURSOR' })
  list(@CurrentUser() user: AuthUser, @Query({ schema: ChatThreadsQuery }) query: ChatThreadsQuery): Promise<ChatThreadPage> {
    return this.chats.list(asCustomer(user), query);
  }

  @ApiOperation({ summary: 'How many of my chats have unread messages (customers)', description: UNREAD })
  @Get('unread')
  @AccountKind('customer')
  @ApiResponse({ status: 200, description: 'The count', standardSchema: ChatUnread })
  unread(@CurrentUser() user: AuthUser): Promise<ChatUnread> {
    return this.chats.unread(asCustomer(user));
  }

  @ApiOperation({ summary: 'Mark a chat of mine read up to a message (customers)', description: READ })
  @Post(':id/read')
  @HttpCode(204)
  @AccountKind('customer')
  @ApiResponse({ status: 204, description: 'Marked' })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  markRead(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: MarkChatReadRequest }) body: MarkChatReadRequest): Promise<void> {
    return this.chats.markRead(asCustomer(user), id, body.messageId);
  }

  @ApiOperation({ summary: 'A chat of mine with its open booking (customers)' })
  @Get(':id')
  @AccountKind('customer')
  @ApiResponse({ status: 200, description: 'The thread', standardSchema: ChatThread })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  thread(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string): Promise<ChatThread> {
    return this.chats.thread(asCustomer(user), id);
  }

  @ApiOperation({ summary: 'Messages of a chat of mine (customers)', description: MESSAGES })
  @Get(':id/messages')
  @AccountKind('customer')
  @ApiResponse({ status: 200, description: 'A page of messages', standardSchema: ChatMessagePage })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  messages(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string, @Query({ schema: ChatMessagesQuery }) query: ChatMessagesQuery): Promise<ChatMessagePage> {
    return this.chats.messages(asCustomer(user), id, query);
  }

  @ApiOperation({ summary: 'Send a message to a provider (customers)', description: SEND })
  @Post(':id/messages')
  @Idempotent()
  @AccountKind('customer')
  @ApiResponse({ status: 201, description: 'The message as sent', standardSchema: ChatMessage })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 422, description: 'CONTACT_DETAILS' })
  send(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: SendMessageRequest }) body: SendMessageRequest): Promise<ChatMessage> {
    return this.chats.send(asCustomer(user), id, body);
  }
}

/** Chat for the provider's team (P08): the Owner and Admins see every thread, an operator those of customers whose job is or was theirs. */
@ApiTags('chat')
@ApiBearerAuth()
@Controller('provider/chats')
export class ProviderChatsController {
  constructor(private readonly chats: Chats) {}

  @ApiOperation({ summary: 'The business’s chats, latest first (operators: their customers’)', description: LIST })
  @Get()
  @MemberRoute()
  @ApiResponse({ status: 200, description: 'One page of threads', standardSchema: ChatThreadPage })
  @ApiResponse({ status: 422, description: 'INVALID_CURSOR' })
  list(@CurrentMember() member: Member, @Query({ schema: ChatThreadsQuery }) query: ChatThreadsQuery): Promise<ChatThreadPage> {
    return this.chats.list(asMember(member), query);
  }

  @ApiOperation({ summary: 'How many of my chats have unread messages (team)', description: `${UNREAD} Each person counts on their own.` })
  @Get('unread')
  @MemberRoute()
  @ApiResponse({ status: 200, description: 'The count', standardSchema: ChatUnread })
  unread(@CurrentMember() member: Member): Promise<ChatUnread> {
    return this.chats.unread(asMember(member));
  }

  @ApiOperation({ summary: 'Mark a customer’s chat read up to a message (for me)', description: READ })
  @Post(':id/read')
  @HttpCode(204)
  @MemberRoute()
  @ApiResponse({ status: 204, description: 'Marked' })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  markRead(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: MarkChatReadRequest }) body: MarkChatReadRequest): Promise<void> {
    return this.chats.markRead(asMember(member), id, body.messageId);
  }

  @ApiOperation({
    summary: 'A customer’s chat with its open booking',
    description: 'For an operator whose job ended or moved: `canSend` false and `readUntil` set.',
  })
  @Get(':id')
  @MemberRoute()
  @ApiResponse({ status: 200, description: 'The thread', standardSchema: ChatThread })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  thread(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<ChatThread> {
    return this.chats.thread(asMember(member), id);
  }

  @ApiOperation({ summary: 'Messages of a customer’s chat', description: `${MESSAGES} An operator whose job ended reads up to when they left.` })
  @Get(':id/messages')
  @MemberRoute()
  @ApiResponse({ status: 200, description: 'A page of messages', standardSchema: ChatMessagePage })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  messages(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Query({ schema: ChatMessagesQuery }) query: ChatMessagesQuery): Promise<ChatMessagePage> {
    return this.chats.messages(asMember(member), id, query);
  }

  @ApiOperation({ summary: 'Send a message to a customer', description: SEND })
  @Post(':id/messages')
  @Idempotent()
  @MemberRoute()
  @ApiResponse({ status: 201, description: 'The message as sent', standardSchema: ChatMessage })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  @ApiResponse({ status: 422, description: 'CONTACT_DETAILS or CHAT_READ_ONLY' })
  send(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: SendMessageRequest }) body: SendMessageRequest): Promise<ChatMessage> {
    return this.chats.send(asMember(member), id, body);
  }
}
