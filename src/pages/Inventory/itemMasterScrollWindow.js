export const ITEM_MASTER_ROW_HEIGHT = 27;
const OVERSCAN = 10;

export function itemMasterScrollWindow(count, top, height) {
  const visibleCount = Math.max(1, Math.ceil(height / ITEM_MASTER_ROW_HEIGHT));
  const first = Math.max(0, Math.min(Math.floor(top / ITEM_MASTER_ROW_HEIGHT), count - visibleCount));
  const start = Math.max(0, first - OVERSCAN);
  const end = Math.min(count, first + visibleCount + OVERSCAN + 1);
  return {
    start, end,
    before: start * ITEM_MASTER_ROW_HEIGHT,
    after: (count - end) * ITEM_MASTER_ROW_HEIGHT
  };
}
