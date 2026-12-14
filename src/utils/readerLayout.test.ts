import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampLeftPanelWidth,
  clampRightPanelWidth,
  getDefaultReaderLayoutState,
  normalizeReaderLayoutState,
  READER_LAYOUT_DEFAULTS,
} from './readerLayout';

test('clampLeftPanelWidth enforces min/max and preserves center reading pane width', () => {
  assert.equal(
    clampLeftPanelWidth(100, 1400, 300, false),
    READER_LAYOUT_DEFAULTS.MIN_LEFT_WIDTH
  );
  assert.equal(clampLeftPanelWidth(320, 1400, 300, false), 320);
  // Narrow container should cap left width so center retains MIN_CENTER_WIDTH (340)
  const capped = clampLeftPanelWidth(500, 960, 300, false);
  assert.ok(960 - capped - 300 - READER_LAYOUT_DEFAULTS.HANDLE_TOTAL_PX >= READER_LAYOUT_DEFAULTS.MIN_CENTER_WIDTH);
});

test('clampRightPanelWidth enforces min/max and expands limit when left is collapsed', () => {
  assert.equal(
    clampRightPanelWidth(120, 1400, 256, false),
    READER_LAYOUT_DEFAULTS.MIN_RIGHT_WIDTH
  );
  const withCollapsedLeft = clampRightPanelWidth(420, 960, 256, true);
  assert.equal(withCollapsedLeft, 420);
});

test('normalizeReaderLayoutState sanitizes persisted values', () => {
  assert.deepEqual(normalizeReaderLayoutState(null), getDefaultReaderLayoutState());
  assert.deepEqual(
    normalizeReaderLayoutState({
      leftWidth: 9999,
      rightWidth: 10,
      leftCollapsed: 1,
      rightCollapsed: false,
    }),
    {
      leftWidth: READER_LAYOUT_DEFAULTS.MAX_LEFT_WIDTH,
      rightWidth: READER_LAYOUT_DEFAULTS.MIN_RIGHT_WIDTH,
      leftCollapsed: true,
      rightCollapsed: false,
    }
  );
});
