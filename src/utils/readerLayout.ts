export const READER_LAYOUT_DEFAULTS = {
  LEFT_WIDTH: 256,
  MIN_LEFT_WIDTH: 180,
  MAX_LEFT_WIDTH: 440,
  RIGHT_WIDTH: 300,
  MIN_RIGHT_WIDTH: 272,
  MAX_RIGHT_WIDTH: 460,
  MIN_CENTER_WIDTH: 340,
  HANDLE_TOTAL_PX: 24,
};

export interface ReaderLayoutState {
  leftWidth: number;
  rightWidth: number;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
}

export function clampLeftPanelWidth(
  proposedWidth: number,
  containerWidth: number,
  rightWidth: number,
  rightCollapsed: boolean
): number {
  const occupiedRight = rightCollapsed ? 44 : rightWidth;
  const maxByContainer = Math.max(
    READER_LAYOUT_DEFAULTS.MIN_LEFT_WIDTH,
    containerWidth -
      occupiedRight -
      READER_LAYOUT_DEFAULTS.MIN_CENTER_WIDTH -
      READER_LAYOUT_DEFAULTS.HANDLE_TOTAL_PX
  );
  const upperBound = Math.min(READER_LAYOUT_DEFAULTS.MAX_LEFT_WIDTH, maxByContainer);
  return Math.round(
    Math.min(upperBound, Math.max(READER_LAYOUT_DEFAULTS.MIN_LEFT_WIDTH, proposedWidth))
  );
}

export function clampRightPanelWidth(
  proposedWidth: number,
  containerWidth: number,
  leftWidth: number,
  leftCollapsed: boolean
): number {
  const occupiedLeft = leftCollapsed ? 44 : leftWidth;
  const maxByContainer = Math.max(
    READER_LAYOUT_DEFAULTS.MIN_RIGHT_WIDTH,
    containerWidth -
      occupiedLeft -
      READER_LAYOUT_DEFAULTS.MIN_CENTER_WIDTH -
      READER_LAYOUT_DEFAULTS.HANDLE_TOTAL_PX
  );
  const upperBound = Math.min(READER_LAYOUT_DEFAULTS.MAX_RIGHT_WIDTH, maxByContainer);
  return Math.round(
    Math.min(upperBound, Math.max(READER_LAYOUT_DEFAULTS.MIN_RIGHT_WIDTH, proposedWidth))
  );
}

export function getDefaultReaderLayoutState(): ReaderLayoutState {
  return {
    leftWidth: READER_LAYOUT_DEFAULTS.LEFT_WIDTH,
    rightWidth: READER_LAYOUT_DEFAULTS.RIGHT_WIDTH,
    leftCollapsed: false,
    rightCollapsed: false,
  };
}

export function normalizeReaderLayoutState(raw: unknown): ReaderLayoutState {
  const defaults = getDefaultReaderLayoutState();
  if (!raw || typeof raw !== 'object') return defaults;
  const record = raw as Record<string, unknown>;
  const leftCollapsed = Boolean(record.leftCollapsed);
  const rightCollapsed = Boolean(record.rightCollapsed);
  const rawLeft =
    typeof record.leftWidth === 'number' && Number.isFinite(record.leftWidth)
      ? record.leftWidth
      : defaults.leftWidth;
  const rawRight =
    typeof record.rightWidth === 'number' && Number.isFinite(record.rightWidth)
      ? record.rightWidth
      : defaults.rightWidth;

  return {
    leftWidth: Math.round(
      Math.min(
        READER_LAYOUT_DEFAULTS.MAX_LEFT_WIDTH,
        Math.max(READER_LAYOUT_DEFAULTS.MIN_LEFT_WIDTH, rawLeft)
      )
    ),
    rightWidth: Math.round(
      Math.min(
        READER_LAYOUT_DEFAULTS.MAX_RIGHT_WIDTH,
        Math.max(READER_LAYOUT_DEFAULTS.MIN_RIGHT_WIDTH, rawRight)
      )
    ),
    leftCollapsed,
    rightCollapsed,
  };
}
