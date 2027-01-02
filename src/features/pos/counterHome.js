export const COUNTER_HOME_QUERY = '?workspace=pos';

export const isCounterHome = (search) =>
  new URLSearchParams(search).get('workspace') === 'pos';

export const counterWorkspacePath = (pathname, segment) =>
  pathname.replace(/\/[^/]+\/?$/, '/' + segment);

// Reuse named Admin routes. Nothing here writes a bill, sends a message, or grants access.
const menu = [
  ['Master', [
    ['Item Master', 'Products'], ['Item Main Category', 'Categories'],
    ['Item Sub Category', 'Subcategories'], ['Brand', 'Brands'], ['Account Master', 'Accounts']
  ]],
  ['Sale View', [
    ['Saved Customer Bills', 'POS', true], ['Orders', 'Orders'], ['Digital Bills', 'DigitalBills']
  ]],
  ['Purchase Entry', [['Purchase Entry', 'PurchaseEntry']], true],
  ['Other', [
    ['Stock Alerts', 'StockAlerts'], ['Stock Movement', 'StockLogs'],
    ['Inventory Reconciliation', 'InventoryReconciliation'], ['Self Checkout', 'SelfCheckout']
  ]],
  ['Touch Sale', [['Touch Sale', 'POS']], true],
  // No SMS gateway is connected to this workspace. Do not route it to push notifications.
  ['SMS', []],
  ['Report', [['Touch Sale Reports', 'TouchSaleReports'], ['Profit & Loss', 'ProfitLoss'], ['Analytics', 'Analytics']]],
  ['Voucher', [['Voucher Transactions', 'Transaction']], true],
  ['Settings', [['Admin Settings', 'AppConfig']], true],
  ['Support', [['Support Tickets', 'SupportTickets']], true],
  ['Exit', [['Back to Dashboard', 'Dashboard']], true]
];

export function getCounterHomeMenus(isAllowed) {
  if (typeof isAllowed !== 'function') return [];
  return menu.flatMap(([label, entries, direct]) => {
    if (label === 'SMS') return [{ label, unavailable: true, entries: [] }];
    const allowed = entries.filter(([, tab]) => isAllowed(tab));
    return allowed.length ? [{ label, direct: Boolean(direct), entries: allowed }] : [];
  });
}
