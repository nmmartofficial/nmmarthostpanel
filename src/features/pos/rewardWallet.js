export const REWARD_PAISE_PER_POINT = 10;
export function rewardPointsValue(points) {
  const text = String(points ?? '').trim();
  if (!/^[1-9]\d{0,9}$/.test(text)) return null;
  const count = Number(text);
  return count <= 2147483647 ? { count, credit: count * REWARD_PAISE_PER_POINT / 100 } : null;
}

export const REWARD_ERRORS = Object.freeze({
  POS_REWARD_INVALID_CUSTOMER: 'Select an active customer from this store.',
  POS_REWARD_INSUFFICIENT_POINTS: 'The customer no longer has enough points. Reload the balance.',
  POS_REWARD_WALLET_UNAVAILABLE: 'This wallet is inactive or unavailable. No points were deducted.',
  POS_REWARD_INVALID_REQUEST: 'Check the customer and number of points.',
  POS_RETRY_NOT_AUTHORIZED: 'This login is not allowed to convert points for this store.'
});
