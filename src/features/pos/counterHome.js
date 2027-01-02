export const COUNTER_HOME_QUERY = '?workspace=pos';
export const COUNTER_SALE_VIEW_QUERY = COUNTER_HOME_QUERY + '&view=saved-bills';
export const isCounterSaleView = (search) =>
  isCounterHome(search) && new URLSearchParams(search).get('view') === 'saved-bills';

export const isCounterHome = (search) =>
  new URLSearchParams(search).get('workspace') === 'pos';

export const counterWorkspacePath = (pathname, segment) =>
  pathname.replace(/\/[^/]+\/?$/, '/' + segment);

// Reuse named Admin routes. Nothing here writes a bill, sends a message, or grants access.
const menu = [
  ['Master', [
    ['Item Master', 'Products'],
    ['Size Master', 'SizeMaster'],
    ['Item Unit Master', 'Units'],
    ['Item Brand Master', 'Brands'],
    ['Item Sub Category Master', 'Subcategories'],
    ['Item Main Category Master', 'Categories'],
    ['Scheme Master Amount', 'SchemeAmount'],
    ['Counter Master', 'CounterMaster'],
    ['Happy Hours', 'HappyHours'],
    ['Buy X Get Y', 'BuyXGetY'],
    ['Branch Master', 'BranchMaster', false, true],
    ['Account Master', 'Accounts'],
    ['Account Group', null],
    ['Customer Type Master', 'CustomerTypeMaster'],
    ['Item Rate Mapping', 'ItemRateMapping'],
    ['Item Offer Discount', 'Offers'],
    ['Item Scheme Master', 'Offers'],
    ['CARD Scheme Master', null],
    ['Manage Discount Brand/Party Wise', null],
    ['Bill Type Master', null, false, true],
    ['City Master', null, false, true],
    ['State Master', null],
    ['User Opening Master', null, false, true],
    ['User Master', 'UserMaster'],
    ['Branch Master', 'BranchMaster'],
    ['Department Master', 'Departments', false, true],
    ['Series Master', null],
    ['Sales Man Master', null],
    ['Discount Master', 'Offers'],
    ['Delivery Customer', 'DeliveryCustomers'],
    ['Delivery Boy Master', 'DeliveryBoys'],
    ['Printer Setting', null]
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
    const canSeeMasterReference = label === 'Master' && (isAllowed('Products') || isAllowed('Accounts'));
    const allowed = entries.filter(([, tab]) => tab ? isAllowed(tab) : canSeeMasterReference);
    return allowed.length ? [{ label, direct: Boolean(direct), entries: allowed }] : [];
  });
}
