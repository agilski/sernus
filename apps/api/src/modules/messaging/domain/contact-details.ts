/**
 * The soft warning (roadmap 7.2, owner decided: warn the sender): an Indonesian mobile number
 * (08…, 62 8…, +62 8…, with spaces, dots or dashes) or a WhatsApp link. Nothing is blocked; the
 * app asks "send anyway?" first. Money (Rp 150.000.000), times (08.00) and references don't match.
 */
const MOBILE = /(?<![\d+])(?:\+?62|0)[\s.-]?8(?:[\s.-]?\d){7,11}(?!\d)/;
const WHATSAPP_LINK = /\bwa\.me\/|\bwa\.link\/|whatsapp\.com/i;

export const mentionsContactDetails = (text: string): boolean => MOBILE.test(text) || WHATSAPP_LINK.test(text);
