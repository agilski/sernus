import * as Crypto from 'expo-crypto';
import { useState } from 'react';

import type { PickedPhoto } from '@/hooks/use-booking';
import { useSendMessage, useUploadChatPhoto } from '@/hooks/use-chats';
import { problemOf } from '@/utils/problem';

/** A message on its way (or that didn't go), shown at the end of the thread until the API has it. */
export type Pending = { key: string; status: 'sending' | 'failed' } & ({ kind: 'text'; body: string; confirmContact: boolean } | { kind: 'photo'; photo: PickedPhoto; mediaId: string | null });

export interface OutboxCallbacks {
  /** The text has a phone number or WhatsApp link: ask first (422 CONTACT_DETAILS). */
  onContactDetails: (body: string) => void;
  /** Sernus banned this customer from chatting (403 CUSTOMER_BANNED). */
  onBanned: (pending: Pending) => void;
}

/**
 * Sending in a thread: each message gets its own key once, so tapping Not sent sends the same message
 * again (the API answers a repeat with the message it already has). A photo is uploaded once.
 */
export function useOutbox(threadId: string, { onContactDetails, onBanned }: OutboxCallbacks) {
  const [items, setItems] = useState<Pending[]>([]);
  const send = useSendMessage(threadId);
  const upload = useUploadChatPhoto();

  const patch = (key: string, changes: Partial<Pending>) => setItems((list) => list.map((p) => (p.key === key ? ({ ...p, ...changes } as Pending) : p)));
  const drop = (key: string) => setItems((list) => list.filter((p) => p.key !== key));

  const run = async (item: Pending) => {
    patch(item.key, { status: 'sending' });
    try {
      if (item.kind === 'text') {
        await send.mutateAsync({ body: { kind: 'text', body: item.body, confirmContact: item.confirmContact }, key: item.key });
      } else {
        const mediaId = item.mediaId ?? (await upload.mutateAsync(item.photo));
        patch(item.key, { mediaId });
        await send.mutateAsync({ body: { kind: 'photo', mediaId, body: null, confirmContact: false }, key: item.key });
      }
      drop(item.key);
    } catch (error) {
      const code = problemOf(error)?.code;
      if (code === 'CONTACT_DETAILS' && item.kind === 'text') {
        drop(item.key);
        onContactDetails(item.body);
      } else if (code === 'CUSTOMER_BANNED') {
        drop(item.key);
        onBanned(item);
      } else {
        patch(item.key, { status: 'failed' });
      }
    }
  };

  const add = (item: Pending) => {
    setItems((list) => [...list, item]);
    void run(item);
  };

  return {
    items,
    /** `confirmContact` after the customer chose Send anyway: a new message, so a new key. */
    sendText: (body: string, confirmContact = false) => add({ key: Crypto.randomUUID(), status: 'sending', kind: 'text', body, confirmContact }),
    sendPhoto: (photo: PickedPhoto) => add({ key: Crypto.randomUUID(), status: 'sending', kind: 'photo', photo, mediaId: null }),
    retry: (key: string) => {
      const item = items.find((p) => p.key === key);
      if (item && item.status === 'failed') void run(item);
    },
  };
}
