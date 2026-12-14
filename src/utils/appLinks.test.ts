import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMobileOnlineUrl,
  DEFAULT_SHARED_WEB_APP_URL,
  isLikelyMobileDevice,
  resolveInitialEngineForEnvironment,
} from './appLinks';

test('buildMobileOnlineUrl appends ?mode=online cleanly without trailing slash issues', () => {
  assert.equal(
    buildMobileOnlineUrl(`${DEFAULT_SHARED_WEB_APP_URL}/`),
    `${DEFAULT_SHARED_WEB_APP_URL}/?mode=online`
  );
  assert.equal(
    buildMobileOnlineUrl(DEFAULT_SHARED_WEB_APP_URL),
    `${DEFAULT_SHARED_WEB_APP_URL}/?mode=online`
  );
});

test('isLikelyMobileDevice detects mobile UA and narrow phone viewports', () => {
  assert.equal(isLikelyMobileDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)', 390), true);
  assert.equal(isLikelyMobileDevice('Mozilla/5.0 (Linux; Android 14)', 412), true);
  assert.equal(isLikelyMobileDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 390), true);
  assert.equal(isLikelyMobileDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 1440), false);
});

test('resolveInitialEngineForEnvironment enables online Gemini automatically on ?mode=online or first mobile online visit', () => {
  assert.equal(
    resolveInitialEngineForEnvironment({
      search: '?mode=online',
      hasSavedPrefs: true,
      savedEngine: 'offline-clone',
      isOnline: true,
      isMobile: true,
    }),
    'gemini'
  );

  assert.equal(
    resolveInitialEngineForEnvironment({
      search: '',
      hasSavedPrefs: false,
      isOnline: true,
      isMobile: true,
    }),
    'gemini'
  );

  assert.equal(
    resolveInitialEngineForEnvironment({
      search: '',
      hasSavedPrefs: true,
      savedEngine: 'offline-clone',
      isOnline: true,
      isMobile: true,
    }),
    'offline-clone'
  );

  assert.equal(
    resolveInitialEngineForEnvironment({
      search: '?mode=online',
      hasSavedPrefs: false,
      isOnline: false,
      isMobile: true,
    }),
    'offline-clone'
  );

  assert.equal(
    resolveInitialEngineForEnvironment({
      search: '',
      hasSavedPrefs: false,
      isOnline: true,
      isMobile: false,
    }),
    'offline-clone'
  );
});
