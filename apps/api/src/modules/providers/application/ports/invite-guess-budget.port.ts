/**
 * One budget of wrong invite codes shared by every client (not per IP or account), so guessing
 * codes from many addresses gets nowhere. Once it's spent, preview and join pause for everyone
 * until the window ends, even for a right code: a correct guess mustn't get through mid-attack.
 */
export interface InviteGuessBudget {
  /** False while this window's budget is spent. */
  allows(): Promise<boolean>;
  /** A code that matched no invite. */
  recordMiss(): Promise<void>;
}

export const INVITE_GUESS_BUDGET = Symbol('InviteGuessBudget');
