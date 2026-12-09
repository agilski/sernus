import { v7 } from 'uuid';

/** New entity id: UUIDv7, so ids sort by creation time. */
export const newId = (): string => v7();
