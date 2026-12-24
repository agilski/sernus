import { messages } from '@sernus/i18n';
import { screen } from '@testing-library/react';
import { useTranslations } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from './render';

function Tabs() {
  const t = useTranslations('customer.tabs');
  return <nav>{t('bookings')}</nav>;
}

function ProviderTitle() {
  const t = useTranslations('provider');
  return <h1>{t('tabs.jobs')}</h1>;
}

describe('renderWithIntl', () => {
  it('renders a client component with the app’s English copy', () => {
    renderWithIntl(<Tabs />);

    expect(screen.getByText(messages.en.customer.tabs.bookings)).toBeInTheDocument();
  });

  it('gives the provider app its own namespace', () => {
    renderWithIntl(<ProviderTitle />, { app: 'provider' });

    expect(screen.getByRole('heading', { name: messages.en.provider.tabs.jobs })).toBeInTheDocument();
  });
});
