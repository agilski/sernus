import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { AppProviders } from '@/components/app-providers';

/** A fresh query cache as tests use it (no retries); pass one to `createTestWrapper` to seed it first. */
export const testQueryClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });

/** The app's providers around a hook or screen under test, with a fresh query cache (or the one given). */
export function createTestWrapper(queryClient: QueryClient = testQueryClient()) {
  return function TestWrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <AppProviders queryClient={queryClient}>{children}</AppProviders>
      </QueryClientProvider>
    );
  };
}
