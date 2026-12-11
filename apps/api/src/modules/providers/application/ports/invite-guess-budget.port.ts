/**
 * One budget of wrong invite codes shared by every client (not per IP or account), so guessing
 * codes from many addresses gets nowhere. Once it's spent, preview and join pause for everyone
 * until the window ends, even for a right code: a correct guess mustn't get through mid-attack.
 */
export interface InviteGuessBudget {
  /**
   * Takes one try before the code is looked up, atomically, so tries sent at the same moment
   * can't go past the limit. Null once this window's budget is spent; otherwise a ticket naming
   * the window the try came from.
   */
  take(): Promise<GuessTicket | null>;
  /** The code matched an invite: its try goes back to the window it came from, so only wrong codes use the budget. */
  giveBack(ticket: GuessTicket): Promise<void>;
}

/** Opaque: which window a try was taken from. */
export type GuessTicket = string;

export const INVITE_GUESS_BUDGET = Symbol('InviteGuessBudget');
