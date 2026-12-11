/**
 * One budget of wrong invite codes shared by every client (not per IP or account), so guessing
 * codes from many addresses gets nowhere. Once it's spent, preview and join pause for everyone
 * until the window ends, even for a right code: a correct guess mustn't get through mid-attack.
 */
export interface InviteGuessBudget {
  /**
   * Takes one try before the code is looked up, atomically, so tries sent at the same moment
   * can't go past the limit. False once this window's budget is spent.
   */
  take(): Promise<boolean>;
  /** The code matched an invite: its try goes back, so only wrong codes use the budget. */
  giveBack(): Promise<void>;
}

export const INVITE_GUESS_BUDGET = Symbol('InviteGuessBudget');
