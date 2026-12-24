import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { AppProviders } from '@/components/app-providers';

/** The app's providers around a hook or screen under test, with a fresh query cache. */
export function createTestWrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  return function TestWrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <AppProviders queryClient={queryClient}>{children}</AppProviders>
      </QueryClientProvider>
    );
  };
}
