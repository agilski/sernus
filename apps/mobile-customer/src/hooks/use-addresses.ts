import type { CreateAddressRequest, UpdateAddressRequest } from '@sernus/contracts';
import { useAuth } from '@sernus/mobile-core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/utils/api';
import { unwrap } from '@/utils/api-error';
import { addressKeys } from '@/utils/query-keys';

/** The customer's saved addresses (CA-16), default first. */
export function useSavedAddresses() {
  const { status } = useAuth();
  return useQuery({
    queryKey: addressKeys.list,
    enabled: status === 'signedIn',
    queryFn: async () => unwrap(await api.GET('/user/addresses')),
  });
}

/** Save a new address (C08 Add address). Refusal: `ADDRESS_LIMIT` (10 already). */
export function useAddAddress() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: async (body: CreateAddressRequest) => unwrap(await api.POST('/user/addresses', { body })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: addressKeys.list }),
  });
}

/** Save changes to an address (C08 Edit address); `makeDefault: true` moves the default here. */
export function useUpdateAddress() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ id, body }: { id: string; body: UpdateAddressRequest }) => unwrap(await api.PATCH('/user/addresses/{id}', { params: { path: { id } }, body })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: addressKeys.list }),
  });
}

/** Delete an address (C08 Delete address); deleting the default makes the newest other one the default. */
export function useDeleteAddress() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: async (id: string) => {
      unwrap(await api.DELETE('/user/addresses/{id}', { params: { path: { id } } }));
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: addressKeys.list }),
  });
}
