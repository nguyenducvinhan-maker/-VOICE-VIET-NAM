import type { ReaderPreferences } from '../types/reader';

export const DEFAULT_SHARED_WEB_APP_URL =
  'https://ais-pre-ptmnwaegaqawhi2mtnewvb-1020448857522.asia-southeast1.run.app';

export function buildMobileOnlineUrl(baseUrl: string = DEFAULT_SHARED_WEB_APP_URL): string {
  const clean = (baseUrl || DEFAULT_SHARED_WEB_APP_URL).trim().replace(/\/+$/, '');
  return `${clean}/?mode=online`;
}

export function isLikelyMobileDevice(userAgent: string, viewportWidth: number): boolean {
  const uaMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
    userAgent || ''
  );
  return uaMobile || (viewportWidth > 0 && viewportWidth <= 767);
}

export function resolveInitialEngineForEnvironment(params: {
  search: string;
  hasSavedPrefs: boolean;
  savedEngine?: ReaderPreferences['engine'];
  isOnline: boolean;
  isMobile: boolean;
}): ReaderPreferences['engine'] {
  const query = new URLSearchParams(params.search || '');
  const modeParam = (query.get('mode') || '').toLowerCase();
  const onlineParam = (query.get('online') || '').toLowerCase();
  const engineParam = query.get('engine');

  if (
    engineParam === 'offline-clone' ||
    engineParam === 'gemini' ||
    engineParam === 'browser'
  ) {
    return engineParam;
  }

  if (modeParam === 'online' || onlineParam === '1' || onlineParam === 'true') {
    return params.isOnline ? 'gemini' : params.savedEngine || 'offline-clone';
  }

  if (!params.hasSavedPrefs && params.isMobile && params.isOnline) {
    return 'gemini';
  }

  return params.savedEngine || 'offline-clone';
}
