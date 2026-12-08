import { createSernusClient } from '@sernus/api-client';
import * as SecureStore from 'expo-secure-store';

export const apiBaseUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';

export const ACCESS_TOKEN_KEY = 'sernus.accessToken';

export const api = createSernusClient({
  baseUrl: apiBaseUrl,
  getAccessToken: () => SecureStore.getItemAsync(ACCESS_TOKEN_KEY),
});
