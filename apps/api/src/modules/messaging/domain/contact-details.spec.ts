import { describe, expect, it } from 'vitest';
import { mentionsContactDetails } from './contact-details.js';

describe('the contact details warning', () => {
  it.each([
    'Hubungi saya di 0812-3456-7890 ya',
    'nomor saya +62 812 3456 7890',
    '6281234567890',
    '081234567',
    'WA 0812.3456.789',
    'chat aja di wa.me/6281234567890',
    'https://api.whatsapp.com/send?phone=62812',
    'join https://chat.whatsapp.com/AbCdEf',
    'WA.LINK/abc',
  ])('spots "%s"', (text) => {
    expect(mentionsContactDetails(text)).toBe(true);
  });

  it.each([
    'Total Rp 150.000.000',
    'Buka jam 08.00-17.00',
    'Booking SRN-2612-0042',
    'Jl. Melati 12, RT 08 RW 12',
    'Saya pakai WhatsApp juga',
    '08123456',
    'AC 2 PK, 3 unit, lantai 08',
    'NIK 3275081234567890',
    'No. pesanan 12081234567',
    'Kode 0812345678901234',
  ])('lets "%s" through', (text) => {
    expect(mentionsContactDetails(text)).toBe(false);
  });
});
