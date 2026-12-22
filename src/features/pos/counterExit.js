// Never navigate on a failed or unconfirmed hold. A pending payment must be
// reconciled in the original counter session before any exit is attempted.
export async function exitCounter({ choice, locked, itemCount, hold, exit }) {
  if (locked || !['empty', 'hold', 'discard'].includes(choice)) return 'blocked';
  if (choice === 'empty' && itemCount > 0) return 'blocked';
  if (choice === 'hold') {
    try {
      if (await hold({ focusAfter: false }) !== true) return 'hold_failed';
    } catch {
      return 'hold_failed';
    }
  }
  exit();
  return 'exited';
}
