import { createTestMeter } from '../../../shared/infrastructure/metrics/testing.js';
import { FakeVerificationSender } from '../../../../test/fakes/identity.fakes.js';
import { MeteredVerificationSender } from './metered-verification-sender.js';

const message = { to: '+6281234567890', code: '123456', channel: 'whatsapp', purpose: 'sign_up', locale: 'en' } as const;

describe('MeteredVerificationSender', () => {
  it('counts sends by channel and result (the "verification codes failing" alert), never the number', async () => {
    const { meter, points } = createTestMeter();
    const inner = new FakeVerificationSender();
    inner.failing.add('whatsapp');
    const sender = new MeteredVerificationSender(inner, meter);

    expect(await sender.send(message)).toBe(false);
    expect(await sender.send({ ...message, channel: 'sms' })).toBe(true);

    const recorded = (await points('sernus.verification_code.sends')).map((p) => ({ attributes: p.attributes, value: p.value }));
    expect(recorded).toEqual(
      expect.arrayContaining([
        { attributes: { channel: 'whatsapp', purpose: 'sign_up', result: 'failed' }, value: 1 },
        { attributes: { channel: 'sms', purpose: 'sign_up', result: 'sent' }, value: 1 },
      ]),
    );
  });

  it('counts an adapter error as failed and lets the caller fall back', async () => {
    const { meter, points } = createTestMeter();
    const sender = new MeteredVerificationSender({ send: () => Promise.reject(new Error('provider down')) }, meter);
    expect(await sender.send(message)).toBe(false);
    expect((await points('sernus.verification_code.sends'))[0]?.attributes).toMatchObject({ result: 'failed' });
  });
});
