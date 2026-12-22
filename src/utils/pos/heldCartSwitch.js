/** Coordinate an already-authorized resume choice; no client-side claim of success. */
export async function switchHeldCart(request, choice, { holdCurrent, restore, replace }) {
  let heldCurrent = Boolean(request.heldCurrent);
  let resumeStarted = false;
  try {
    if (choice === 'hold' && !heldCurrent) {
      if (!await holdCurrent()) {
        return { ...request, choice, error: 'Current bill was not confirmed on hold. Nothing was replaced. Retry Hold current bill.', locked: true };
      }
      heldCurrent = true;
    }
    resumeStarted = true;
    const data = await restore(request.bill);
    if (!data || !Array.isArray(data.cart) || data.cart.length === 0) throw new Error('Could not verify the resumed bill.');
    replace(data);
    return null;
  } catch (error) {
    const unavailable = resumeStarted && /POS_HELD_BILL_(NOT_AVAILABLE|AUTHORIZATION_REQUIRED)/.test(error?.message || '');
    return { ...request, choice, heldCurrent, locked: !unavailable,
      error: (heldCurrent ? 'Current bill is safely held. ' : 'Current cart has not been cleared. ') +
        (unavailable ? 'The selected bill is unavailable. Cancel and refresh.' : 'Restore is unconfirmed. Retry the same bill.') };
  }
}
