import { router } from 'expo-router';

/** Go back if there is history (e.g. deep links or web reloads have none), otherwise go home. */
export function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}
