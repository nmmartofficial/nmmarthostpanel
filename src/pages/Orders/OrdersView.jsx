import { reserveRequest } from '../../utils/pos/retryJournal';
import { canArchive, statusOptions, isOnline } from './orderProtection.js';
import { paymentRows } from './paymentRows.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Eye,
  Printer,
  Archive,
  X,
  Edit2,
  User,
  MapPin,
  CreditCard,
  Truck,
  RefreshCw,
  Undo2,
  Package
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../../utils/helpers';
import { handleERPAction, ACTION_TYPES } from '../../erpController';
import { dbSync } from '../../dbSync';
import { DB_SCHEMA } from '../../dbSchema';
import { supabase } from '../../supabase';

const parseStoredOrderItems = (items) => {
  if (Array.isArray(items)) {
    return items;
  }

  if (typeof items !== 'string') {
    return [];
  }

  try {
    const parsed = JSON.parse(items);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const getProductRate = (product) => {
  return Number(
    product?.sale_rate ??
    product?.onlinerate ??
    product?.online_rate ??
    product?.retail_rate ??
    product?.restrate ??
    product?.mrp ??
    0
  );
};

const getValidImageUrl = (item) => {
  const image =
    item?.image_url ??
    item?.picture ??
    '';

  if (!image) {
    return '';
  }

  const value = String(image).trim();

  if (!value) {
    return '';
  }

  if (value.includes('/products/null')) {
    return '';
  }

  if (value === 'null' || value === 'undefined') {
    return '';
  }

  return value;
};

const escapePrintHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

const getOrderStatus = (order) =>
  String(order?.order_status ?? order?.status ?? 'pending').toLowerCase();

const getOrderStatusStyle = (status) => {
  const normalized = String(status).toLowerCase();
  if (normalized === 'delivered') return 'bg-emerald-100 text-emerald-700 border-emerald-200';
  if (normalized === 'cancelled' || normalized === 'returned') return 'bg-red-100 text-red-700 border-red-200';
  if (normalized === 'out_for_delivery') return 'bg-violet-100 text-violet-700 border-violet-200';
  if (normalized === 'packed') return 'bg-amber-100 text-amber-700 border-amber-200';
  if (normalized === 'confirmed') return 'bg-blue-100 text-blue-700 border-blue-200';
  return 'bg-orange-100 text-orange-700 border-orange-200';
};

export default function OrdersView({
  orders,
  filter,
  fetchInitialData,
  appConfig,
  currentUser
}) {
  const safeOrders = Array.isArray(orders) ? orders : [];

  const [selectedOrder, setSelectedOrder] = useState(null);
  const [orderItems, setOrderItems] = useState([]);
  const [orderItemSummaries, setOrderItemSummaries] = useState({});
  const [loadingItems, setLoadingItems] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [dateFilter, setDateFilter] = useState('Today');
  const [paymentFilter, setPaymentFilter] = useState('All');
  const [archived, setArchived] = useState(false);
  const [statusFilter, setStatusFilter] = useState('All');

  const [isEditing, setIsEditing] = useState(false);
  const [editFormData, setEditFormData] = useState({});

  const [showReturnModal, setShowReturnModal] = useState(false);
  const [returnReason, setReturnReason] = useState('');
  const [returnableItems, setReturnableItems] = useState([]);
  const [returnLoading, setReturnLoading] = useState(false);
  const [returnSubmitting, setReturnSubmitting] = useState(false);
  const [returnError, setReturnError] = useState('');
  const [returnResult, setReturnResult] = useState(null);
  const submittingReturn = useRef(false);
  const returnRequestsRef = useRef(new Map());

  /*
   * ============================================================
   * ORDER ITEM SUMMARY
   * ============================================================
   *
   * orders.items is the primary source.
   *
   * Example:
   * [
   *   {
   *     name: "TATA POHA 500g",
   *     quantity: 2,
   *     image_url: "",
   *     line_total: 134,
   *     product_id: 10616,
   *     unit_price: 67
   *   }
   * ]
   */
  useEffect(() => {
    const summaries = {};

    safeOrders.forEach((order) => {
      const items = parseStoredOrderItems(order?.items);

      const summary = items
        .map((item) => {
          const name = String(
            item?.name ??
            item?.product_name ??
            ''
          ).trim();

          const quantity =
            Number(
              item?.quantity ??
              item?.qty ??
              1
            ) || 1;

          if (!name) {
            return '';
          }

          return quantity > 1
            ? `${name} x${quantity}`
            : name;
        })
        .filter(Boolean)
        .join(', ');

      summaries[order.id] = summary;
    });

    setOrderItemSummaries(summaries);
  }, [orders]);

  /*
   * ============================================================
   * FILTERED ORDERS
   * ============================================================
   */
  const filteredOrders = useMemo(() => {
    let result = safeOrders.filter(o => Boolean(o.admin_archived_at) === archived);

    if (filter) {
      result = result.filter(
        (order) =>
          String(order?.order_status ?? '')
            .toLowerCase() ===
          String(filter).toLowerCase()
      );
    }

    if (paymentFilter !== 'All') {
      result = result.filter((order) => {
        const method = String(
          order?.payment_method ?? 'Cash'
        ).toLowerCase();

        if (paymentFilter === 'Online') return isOnline(order);
        if (paymentFilter === 'Self-Checkout') {
          return (
            method.includes('self') ||
            method.includes('app')
          );
        }

        return (
          method ===
          paymentFilter.toLowerCase()
        );
      });
    }

    if (statusFilter !== 'All') {
      result = result.filter((order) => {
        const status = String(
          order?.order_status ??
          order?.status ??
          'pending'
        ).toLowerCase();
        return status === statusFilter.toLowerCase();
      });
    }

    const now = new Date();

    if (dateFilter === 'Today') {
      result = result.filter((order) => {
        if (!order?.created_at) {
          return false;
        }

        return (
          new Date(
            order.created_at
          ).toDateString() === now.toDateString()
        );
      });
    }

    if (dateFilter === '1 Month') {
      const date = new Date();
      date.setMonth(date.getMonth() - 1);

      result = result.filter(
        (order) =>
          new Date(order.created_at) >= date
      );
    }

    if (dateFilter === '2 Months') {
      const date = new Date();
      date.setMonth(date.getMonth() - 2);

      result = result.filter(
        (order) =>
          new Date(order.created_at) >= date
      );
    }

    if (dateFilter === '4 Months') {
      const date = new Date();
      date.setMonth(date.getMonth() - 4);

      result = result.filter(
        (order) =>
          new Date(order.created_at) >= date
      );
    }

    if (dateFilter === 'Full Year') {
      result = result.filter(
        (order) =>
          new Date(
            order.created_at
          ).getFullYear() === now.getFullYear()
      );
    }

    if (searchTerm.trim()) {
      const search = searchTerm
        .trim()
        .toLowerCase();

      result = result.filter((order) => {
        const billNo = String(
          order?.order_number ?? ''
        ).toLowerCase();

        const mobile = String(
          order?.user_mobile ??
          order?.customer_phone ??
          ''
        ).toLowerCase();

        return (
          billNo.includes(search) ||
          mobile.includes(search)
        );
      });
    }

    return result;
  }, [
    safeOrders,
    archived,
    filter,
    dateFilter,
    paymentFilter,
    statusFilter,
    searchTerm
  ]);

  /*
   * ============================================================
   * TOTAL
   * ============================================================
   */
  const totalFilteredSales = useMemo(() => {
    return filteredOrders.reduce(
      (sum, order) =>
        sum +
        (Number(order?.total_amount) || 0),
      0
    );
  }, [filteredOrders]);

  /*
   * ============================================================
   * LOAD ORDER DETAIL
   * ============================================================
   */
  useEffect(() => {
    if (!selectedOrder) {
      setOrderItems([]);
      return;
    }

    setEditFormData({
      ...selectedOrder
    });

    fetchOrderItems(
      selectedOrder.id,
      selectedOrder
    );
  }, [selectedOrder]);

  const fetchOrderItems = async (
    orderId,
    order = null
  ) => {
    setLoadingItems(true);

    try {
      /*
       * FIRST SOURCE:
       * orders.items
       */
      let sourceItems =
        parseStoredOrderItems(
          order?.items
        );

      /*
       * FALLBACK:
       * Directly fetch the same order row from Supabase.
       *
       * This is only used when the orders prop does not
       * already contain items.
       */
      if (sourceItems.length === 0) {
        const { data, error } = await supabase
          .from(DB_SCHEMA.ORDERS.table)
          .select('id,items')
          .eq('id', orderId)
          .maybeSingle();

        if (error) {
          console.error(
            'Order items fetch failed:',
            error
          );
        } else {
          sourceItems =
            parseStoredOrderItems(
              data?.items
            );
        }
      }

      /*
       * Product IDs from JSON snapshot.
       */
      const productIds = [
        ...new Set(
          sourceItems
            .map((item) =>
              Number(
                item?.product_id ??
                item?.productId
              )
            )
            .filter(Number.isFinite)
        )
      ];

      /*
       * Fetch product master only for missing
       * rate/image information.
       */
      let products = [];

      if (productIds.length > 0) {
        try {
          products =
            await dbSync.fetch(
              DB_SCHEMA.PRODUCTS.table,
              {
                in: {
                  column: 'id',
                  values: productIds
                },
                includeDeleted: true
              }
            );
        } catch (productError) {
          console.error(
            'Product master fetch failed:',
            productError
          );
        }
      }

      const productsById = new Map(
        (products || []).map((product) => [
          Number(product.id),
          product
        ])
      );

      /*
       * Normalize items for UI.
       */
      const normalizedItems =
        sourceItems.map(
          (item, index) => {
            const productId = Number(
              item?.product_id ??
              item?.productId
            );

            const product =
              productsById.get(productId);

            const quantity =
              Number(
                item?.quantity ??
                item?.qty ??
                1
              ) || 1;

            const rate =
              Number(
                item?.unit_price ??
                item?.rate ??
                item?.price ??
                getProductRate(product)
              ) || 0;

            const total =
              Number(
                item?.line_total ??
                item?.total
              ) ||
              rate * quantity;

            const imageUrl =
              getValidImageUrl(item) ||
              getValidImageUrl(product);

            const productName = String(
              item?.name ??
              item?.product_name ??
              product?.name ??
              `Product #${productId || ''}`
            ).trim();

            const mrp =
  Number(
    item?.mrp ??
    product?.mrp ??
    0
  ) || 0;

const saleRate =
  Number(
    item?.sale_rate ??
    item?.unit_price ??
    item?.rate ??
    item?.price ??
    product?.sale_rate ??
    product?.onlinerate ??
    product?.online_rate ??
    product?.retail_rate ??
    product?.restrate ??
    0
  ) || 0;

const discountPercent =
  Number(
    item?.discount_percent ??
    item?.discount ??
    product?.dis_percent ??
    product?.discount_percent ??
    product?.dis ??
    0
  ) || 0;

const hsnCode = String(
  item?.hsn_code ??
  item?.hsncode ??
  item?.HSNCODE ??
  product?.hsncode ??
  product?.HSNCODE ??
  product?.hsn_code ??
  ''
).trim();

return {
  ...item,
  id:
    item?.id ??
    `${orderId}-${productId || index}`,
  product_id: productId,
  product_name: productName,
  quantity,
  mrp,
  discount_percent: discountPercent,
  hsn_code: hsnCode,
  rate: saleRate,
  sale_rate: saleRate,
  total,
  image_url: imageUrl
};
          }
        );

      setOrderItems(normalizedItems);
    } catch (error) {
      console.error(
        'Error fetching order items:',
        error
      );

      setOrderItems([]);
    } finally {
      setLoadingItems(false);
    }
  };

  /*
   * ============================================================
   * PRINT
   * ============================================================
   */
  const printOrderBill = async (order, items = null) => {
  const printableItems =
    Array.isArray(items) && items.length > 0
      ? items
      : parseStoredOrderItems(order?.items);

  const orderNumber =
    order?.order_number ??
    order?.order_no ??
    order?.order_id_str ??
    order?.id ??
    '';

  const orderDate = order?.created_at
    ? new Date(order.created_at).toLocaleString('en-IN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })
    : new Date().toLocaleString('en-IN');

  const customerName =
    order?.customer_name ||
    'Walk-in Customer';

  const customerMobile =
    order?.user_mobile ||
    order?.customer_phone ||
    order?.customer_mobile ||
    '';

  const paymentMethod =
    order?.payment_method ||
    order?.payment_mode ||
    'Cash';

  const orderStatus =
    order?.order_status ||
    order?.status ||
    'Completed';

  const subtotal =
    Number(
      order?.subtotal ??
      order?.total_amount ??
      order?.total ??
      0
    ) || 0;

  const discount =
    Number(order?.discount ?? 0) || 0;

  const couponDiscount =
    Number(order?.coupon_discount ?? 0) || 0;

  const deliveryCharge =
    Number(order?.delivery_charge ?? 0) || 0;

  const packagingCharge =
    Number(order?.packaging_charge ?? 0) || 0;

  const cgst =
    Number(order?.cgst_amount ?? 0) || 0;

  const sgst =
    Number(order?.sgst_amount ?? 0) || 0;

  const igst =
    Number(order?.igst_amount ?? 0) || 0;

  const roundOff =
    Number(order?.round_off ?? 0) || 0;

  const grandTotal =
    Number(
      order?.total_amount ??
      order?.total ??
      0
    ) || 0;

  const rows = printableItems
    .map((item) => {
      const name =
        item?.product_name ??
        item?.name ??
        `Product #${item?.product_id ?? ''}`;

      const quantity =
        Number(
          item?.quantity ??
          item?.qty ??
          1
        ) || 1;

      const rate =
        Number(
          item?.sale_rate ??
          item?.rate ??
          item?.unit_price ??
          item?.price ??
          0
        ) || 0;

      const total =
        Number(
          item?.total ??
          item?.line_total ??
          0
        ) || rate * quantity;

      const discountPercent =
        Number(
          item?.discount_percent ??
          item?.discount ??
          0
        ) || 0;

      return `
        <div class="item">
          <div class="item-name">
            ${escapePrintHtml(String(name))}
          </div>

          <div class="item-row">
            <span>
              ${quantity} × ₹${rate.toFixed(2)}
              ${
                discountPercent > 0
                  ? ` • ${discountPercent}% OFF`
                  : ''
              }
            </span>

            <strong>
              ₹${total.toFixed(2)}
            </strong>
          </div>
        </div>
      `;
    })
    .join('');

  const address =
    order?.delivery_address ||
    order?.shipping_address ||
    '';

  const printWindow = window.open(
    '',
    '_blank',
    'width=420,height=800'
  );

  if (!printWindow) {
    alert(
      'Please allow pop-ups to print the bill.'
    );
    return;
  }

  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="UTF-8" />

        <title>
          NM MART - ${escapePrintHtml(
            String(orderNumber)
          )}
        </title>

        <style>
          * {
            box-sizing: border-box;
          }

          html,
          body {
            width: 80mm;
            margin: 0;
            padding: 0;
            background: #ffffff;
          }

          body {
            font-family:
              Arial,
              Helvetica,
              sans-serif;

            color: #000000;

            font-size: 11px;
            line-height: 1.35;

            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }

          .receipt {
            width: 80mm;
            max-width: 80mm;

            padding: 4mm 3.5mm 5mm;

            margin: 0 auto;

            background: #ffffff;
          }

          .center {
            text-align: center;
          }

          .brand {
            font-size: 23px;
            font-weight: 900;
            letter-spacing: 1px;
            margin-bottom: 2px;
          }

          .tagline {
            font-size: 9px;
            font-weight: 600;
            margin-bottom: 4px;
          }

          .business-info {
            font-size: 9px;
            line-height: 1.45;
          }

          .tax-invoice {
            margin-top: 7px;
            padding: 4px 0;

            border-top: 1px dashed #000;
            border-bottom: 1px dashed #000;

            font-size: 13px;
            font-weight: 800;
            letter-spacing: 1px;
          }

          .meta {
            margin-top: 7px;
            font-size: 9.5px;
          }

          .meta-row {
            display: flex;
            justify-content: space-between;
            gap: 8px;
            margin-bottom: 2px;
          }

          .meta-row span:first-child {
            font-weight: 700;
          }

          .divider {
            border-top: 1px dashed #000;
            margin: 7px 0;
          }

          .section-title {
            font-size: 10px;
            font-weight: 800;
            text-transform: uppercase;
            margin-bottom: 4px;
          }

          .item {
            padding: 5px 0;
            border-bottom: 1px dashed #b8b8b8;
          }

          .item-name {
            font-size: 10.5px;
            font-weight: 700;
            line-height: 1.25;

            padding-right: 2px;
          }

          .item-row {
            display: flex;
            justify-content: space-between;
            align-items: center;

            gap: 8px;

            margin-top: 2px;

            font-size: 9.5px;
          }

          .item-row strong {
            font-size: 10px;
            white-space: nowrap;
          }

          .summary {
            margin-top: 7px;
          }

          .summary-row {
            display: flex;
            justify-content: space-between;
            gap: 8px;

            font-size: 10px;

            margin: 3px 0;
          }

          .summary-row strong {
            white-space: nowrap;
          }

          .grand-total {
            margin-top: 7px;

            padding: 7px 0;

            border-top: 1.5px solid #000;
            border-bottom: 1.5px solid #000;

            display: flex;
            justify-content: space-between;
            align-items: center;

            font-size: 14px;
            font-weight: 900;
          }

          .payment {
            margin-top: 7px;

            padding: 5px 0;

            border-bottom: 1px dashed #000;
          }

          .payment-row {
            display: flex;
            justify-content: space-between;

            font-size: 10px;

            margin: 2px 0;
          }

          .address {
            margin-top: 6px;

            font-size: 9px;
            line-height: 1.35;
          }

          .footer {
            text-align: center;

            margin-top: 10px;

            font-size: 9px;
            line-height: 1.45;
          }

          .footer strong {
            font-size: 10px;
          }

          .cut-space {
            height: 8mm;
          }

          @page {
            size: 80mm auto;
            margin: 0;
          }

          @media print {
            html,
            body {
              width: 80mm;
              margin: 0;
              padding: 0;
            }

            .receipt {
              width: 80mm;
              max-width: 80mm;

              margin: 0;
              padding: 3mm 3.5mm 5mm;
            }

            .no-print {
              display: none !important;
            }
          }
        </style>
      </head>

      <body>

        <div class="receipt">

          <!-- HEADER -->

          <div class="center">

            <div class="brand">
              NM MART
            </div>

            <div class="tagline">
              SHOP MORE • SAVE MORE
            </div>

            <div class="business-info">
              Manjhanpur, Kaushambi
              <br />
              GSTIN: 09CCFPR9966P1Z9
              <br />
              Helpline Number: 8282827240
            </div>

            <div class="tax-invoice">
              TAX INVOICE
            </div>

          </div>


          <!-- BILL DETAILS -->

          <div class="meta">

            <div class="meta-row">
              <span>Bill No.</span>
              <span>
                ${escapePrintHtml(
                  String(orderNumber)
                )}
              </span>
            </div>

            <div class="meta-row">
              <span>Date</span>
              <span>
                ${escapePrintHtml(orderDate)}
              </span>
            </div>

            <div class="meta-row">
              <span>Customer</span>
              <span>
                ${escapePrintHtml(
                  String(customerName)
                )}
              </span>
            </div>

            ${
              customerMobile
                ? `
                  <div class="meta-row">
                    <span>Mobile</span>
                    <span>
                      ${escapePrintHtml(
                        String(customerMobile)
                      )}
                    </span>
                  </div>
                `
                : ''
            }

            <div class="meta-row">
              <span>Status</span>
              <span>
                ${escapePrintHtml(
                  String(orderStatus)
                )}
              </span>
            </div>

          </div>


          <div class="divider"></div>


          <!-- ITEMS -->

          <div class="section-title">
            Items
          </div>

          ${
            rows ||
            `
              <div class="center">
                No items
              </div>
            `
          }


          <!-- TOTALS -->

          <div class="summary">

            <div class="summary-row">
              <span>Subtotal</span>
              <strong>
                ₹${subtotal.toFixed(2)}
              </strong>
            </div>

            ${
              discount > 0
                ? `
                  <div class="summary-row">
                    <span>Discount</span>
                    <strong>
                      -₹${discount.toFixed(2)}
                    </strong>
                  </div>
                `
                : ''
            }

            ${
              couponDiscount > 0
                ? `
                  <div class="summary-row">
                    <span>Coupon</span>
                    <strong>
                      -₹${couponDiscount.toFixed(2)}
                    </strong>
                  </div>
                `
                : ''
            }

            ${
              deliveryCharge > 0
                ? `
                  <div class="summary-row">
                    <span>Delivery</span>
                    <strong>
                      ₹${deliveryCharge.toFixed(2)}
                    </strong>
                  </div>
                `
                : ''
            }

            ${
              packagingCharge > 0
                ? `
                  <div class="summary-row">
                    <span>Packaging</span>
                    <strong>
                      ₹${packagingCharge.toFixed(2)}
                    </strong>
                  </div>
                `
                : ''
            }

            ${
              cgst > 0
                ? `
                  <div class="summary-row">
                    <span>CGST</span>
                    <strong>
                      ₹${cgst.toFixed(2)}
                    </strong>
                  </div>
                `
                : ''
            }

            ${
              sgst > 0
                ? `
                  <div class="summary-row">
                    <span>SGST</span>
                    <strong>
                      ₹${sgst.toFixed(2)}
                    </strong>
                  </div>
                `
                : ''
            }

            ${
              igst > 0
                ? `
                  <div class="summary-row">
                    <span>IGST</span>
                    <strong>
                      ₹${igst.toFixed(2)}
                    </strong>
                  </div>
                `
                : ''
            }

            ${
              roundOff !== 0
                ? `
                  <div class="summary-row">
                    <span>Round Off</span>
                    <strong>
                      ₹${roundOff.toFixed(2)}
                    </strong>
                  </div>
                `
                : ''
            }

          </div>


          <!-- GRAND TOTAL -->

          <div class="grand-total">

            <span>
              GRAND TOTAL
            </span>

            <span>
              ₹${grandTotal.toFixed(2)}
            </span>

          </div>


          <!-- PAYMENT -->

          <div class="payment">

            <div class="payment-row">
              <span>Payment</span>
              <strong>
                ${escapePrintHtml(
                  String(paymentMethod)
                )}
              </strong>
            </div>

            ${paymentRows(order).map(([label, value]) =>
              '<div class="payment-row"><span>' + escapePrintHtml(label) +
              '</span><strong>' + escapePrintHtml(value) + '</strong></div>'
            ).join('')}

          </div>


          ${
            address
              ? `
                <div class="address">
                  <strong>Delivery Address:</strong>
                  <br />
                  ${escapePrintHtml(
                    String(address)
                  )}
                </div>
              `
              : ''
          }


          <!-- FOOTER -->

          <div class="footer">

            <strong>
              Thank You for Shopping!
            </strong>

            <br />

            Please visit again.

            <br /><br />

            NM MART
            <br />
            Shop More • Save More

          </div>


          <!-- SPACE FOR AUTO CUT -->

          <div class="cut-space"></div>

        </div>


        <script>

          window.addEventListener(
            'load',
            function () {

              setTimeout(
                function () {

                  window.focus();

                  window.print();

                },
                500
              );

            }
          );


          window.addEventListener(
            'afterprint',
            function () {

              setTimeout(
                function () {

                  window.close();

                },
                500
              );

            }
          );

        </script>

      </body>
    </html>
  `);

  printWindow.document.close();
};
  /*
   * ============================================================
   * STATUS
   * ============================================================
   */
  const updateStatus = async (
    id,
    status
  ) => {
    if (['cancelled','delivered'].includes(status) && !window.confirm('Confirm final status: ' + status + '?')) return;
    try {
      const { data: updatedOrder, error } = await supabase.rpc(
        'admin_update_order_status',
        {
          p_order_id: id,
          p_order_status: status
        }
      );
      if (error) throw error;
      if (
        !updatedOrder ||
        String(updatedOrder.id) !== String(id) ||
        updatedOrder.order_status !== status
      ) {
        throw new Error(
          'Supabase did not confirm the order status update'
        );
      }

      await fetchInitialData?.();

      if (String(selectedOrder?.id) === String(id)) {
        setSelectedOrder({
          ...selectedOrder,
          ...updatedOrder
        });
      }

      alert('Status Updated');
    } catch (error) {
      console.error(
        'Status update error:',
        error
      );

      alert(
        'Update Error: ' +
          (error?.message || '')
      );
    }
  };

  /*
   * ============================================================
   * EDIT SAVE
   * ============================================================
   */
  const handleEditSave = async () => {
    try {
      const result =
        await handleERPAction(
          DB_SCHEMA.ORDERS.table,
          ACTION_TYPES.UPDATE,
          {
            id: selectedOrder.id,
            total_amount:
              editFormData.total_amount,
            payment_method:
              editFormData.payment_method,
            payment_status:
              editFormData.payment_status,
            customer_name:
              editFormData.customer_name,
            user_mobile:
              editFormData.user_mobile,
            delivery_address:
              editFormData.delivery_address ??
              editFormData.shipping_address ??
              ''
          }
        );

      if (
        !result ||
        result.success === false
      ) {
        throw new Error(
          result?.error ||
            'Update failed'
        );
      }

      alert(
        'Bill updated successfully!'
      );

      setIsEditing(false);

      setSelectedOrder({
        ...selectedOrder,
        ...(result.data || editFormData)
      });

      await fetchInitialData?.(
        true,
        true
      );
    } catch (error) {
      console.error(
        'Bill update error:',
        error
      );

      alert(
        'Update failed: ' +
          (error?.message || '')
      );
    }
  };

  /*
   * ============================================================
   * ARCHIVE
   */
  const archiveButton = order => canArchive(order) && (
    <button type="button" className="inline-flex items-center gap-1 text-xs text-blue-700"
      onClick={async () => {
        const archive = !order.admin_archived_at;
        if (!window.confirm(archive ? 'Archive this closed order? Customer history will stay available.' : 'Restore this order to the list?')) return;
        const {data,error} = await supabase.rpc('admin_archive_order', {p_order_id: order.id, p_archive: archive});
        if (error || data !== true) return alert(error?.message || 'Archive action not confirmed.');
        await fetchInitialData?.();
      }}>
      <Archive size={14} />{order.admin_archived_at ? 'Restore' : 'Archive'}
    </button>
  );

  /*
   * ============================================================
   * RETURN
   * ============================================================
   */
  const openReturnModal = async (order) => {
    setShowReturnModal(true);
    const pendingRequest = returnRequestsRef.current.get(String(order?.id));
    setReturnReason(pendingRequest?.payload?.p_reason || '');
    setReturnError('');
    setReturnResult(null);
    setReturnableItems([]);
    setReturnLoading(true);
    const companyCode = order?.company_code || currentUser?.company_code;
    const tenantId = order?.tenant_id || currentUser?.tenant_id;
    try {
      if (!companyCode || !tenantId) throw new Error('The order tenant/store scope is unavailable.');
      const { data, error } = await supabase.rpc('pos_order_returnable_items', {
        p_order_id: order.id,
        p_company_code: companyCode,
        p_tenant_id: tenantId
      });
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error('The backend returned invalid returnable-item data.');
      const pendingLines = new Map((pendingRequest?.payload?.p_items || []).map((item) => [
        String(item.order_item_id),
        item
      ]));
      setReturnableItems(data.map((item) => {
        const pendingLine = pendingLines.get(String(item.order_item_id));
        return {
          ...item,
          return_quantity: pendingLine ? String(pendingLine.quantity) : '',
          restockable: pendingLine?.restockable === true
        };
      }));
    } catch (error) {
      console.error('Returnable order items load failed:', error);
      setReturnError(error?.message || 'Unable to load returnable items.');
    } finally {
      setReturnLoading(false);
    }
  };

  const handleReturnOrder = async (event) => {
    event.preventDefault();
    if (submittingReturn.current || returnSubmitting || returnResult) return;
    const requestedItems = returnableItems
      .filter((item) => Number(item.return_quantity) > 0)
      .map((item) => ({
        order_item_id: Number(item.order_item_id),
        quantity: Number(item.return_quantity),
        restockable: item.restockable === true
      }));
    if (!requestedItems.length) {
      setReturnError('Enter a return quantity for at least one item.');
      return;
    }
    if (returnableItems.some((item) => (
      Number(item.return_quantity) > 0 && (!Number.isFinite(Number(item.remaining_quantity))
        || Number(item.return_quantity) > Number(item.remaining_quantity))
    ))) {
      setReturnError('A return quantity exceeds the remaining quantity sold.');
      return;
    }
    if (!returnReason.trim()) {
      setReturnError('A return reason is required.');
      return;
    }
    if (requestedItems.some((item) => (
      !Number.isFinite(item.quantity)
      || item.quantity <= 0
      || !Number.isSafeInteger(item.order_item_id)
    ))) {
      setReturnError('Return quantities are invalid.');
      return;
    }

    submittingReturn.current = true;
    setReturnSubmitting(true);
    setReturnError('');
    try {
      const companyCode = selectedOrder?.company_code || currentUser?.company_code;
      const tenantId = selectedOrder?.tenant_id || currentUser?.tenant_id;
      if (!companyCode || !tenantId) throw new Error('The order tenant/store scope is unavailable.');
      const requestPayload = {
        p_order_id: selectedOrder.id,
        p_company_code: companyCode,
        p_tenant_id: tenantId,
        p_items: requestedItems,
        p_reason: returnReason.trim()
      };
      const signature = JSON.stringify(requestPayload);
      const orderKey = String(selectedOrder.id);
      let pendingRequest = returnRequestsRef.current.get(orderKey);
      if (pendingRequest && pendingRequest.signature !== signature) {
        throw new Error('A prior return response may be pending. Retry the unchanged request so the backend can safely confirm its result.');
      }
      if (!pendingRequest) {
        const randomUUID = globalThis.crypto?.randomUUID;
        if (typeof randomUUID !== 'function') {
          throw new Error('Secure request IDs are unavailable in this browser.');
        }
        pendingRequest = {
          signature,
          key: randomUUID.call(globalThis.crypto),
          payload: requestPayload
        };
        returnRequestsRef.current.set(orderKey, pendingRequest);
      }
      if (String(currentUser?.tenant_id) !== String(tenantId) || companyCode !== currentUser?.company_code) {
        throw new Error('Select an order from your active store.');
      }
      const journal = await reserveRequest(currentUser, 'return.' + orderKey, requestPayload, pendingRequest.key);
      if (journal.changed) {
        returnRequestsRef.current.delete(orderKey);
        throw new Error('Verify the earlier return. Only retry the original items and reason.');
      }
      pendingRequest.key = journal.key;
      const { data, error } = await supabase.rpc('process_pos_return', {
        ...pendingRequest.payload,
        p_idempotency_key: pendingRequest.key
      });
      if (error) throw error;
      if (!data || data.return_status !== 'accepted') {
        throw new Error('The backend did not confirm acceptance of this return.');
      }
      returnRequestsRef.current.delete(orderKey);
      setReturnResult(data);
      journal.finish();
      try {
        const { data: refreshedItems, error: refreshError } = await supabase.rpc('pos_order_returnable_items', {
          p_order_id: selectedOrder.id,
          p_company_code: companyCode,
          p_tenant_id: tenantId
        });
        if (refreshError) throw refreshError;
        if (!Array.isArray(refreshedItems)) throw new Error('Invalid refreshed returnable-item data.');
        setReturnableItems(refreshedItems.map((item) => ({
          ...item,
          return_quantity: '',
          restockable: false
        })));
        await fetchInitialData?.();
      } catch (refreshError) {
        console.error('Accepted return follow-up refresh failed:', refreshError);
        setReturnError(`Return accepted; refresh failed: ${refreshError?.message || 'reload order details to see current status.'}`);
      }
    } catch (error) {
      console.error('POS return request failed:', error);
      setReturnError(error?.message || 'Return request failed.');
    } finally {
      submittingReturn.current = false;
      setReturnSubmitting(false);
    }
  };

  const returnAmountPreview = returnableItems.reduce((sum, item) => {
    const quantity = Number(item.return_quantity);
    const soldQuantity = Number(item.sold_quantity);
    const lineTotal = Number(item.total_amount);
    if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(soldQuantity) || soldQuantity <= 0 || !Number.isFinite(lineTotal)) {
      return sum;
    }
    return sum + (lineTotal * quantity / soldQuantity);
  }, 0);

  /*
   * ============================================================
   * RENDER
   * ============================================================
   */
  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3 sm:gap-4">

      {/* SUMMARY */}
      <div className="bg-blue-600 px-3 py-2 sm:px-4 sm:py-3 rounded-xl text-white shadow-lg flex justify-between items-center flex-shrink-0">
        <div>
          <p className="text-[10px] font-black uppercase tracking-widest opacity-80">
            Report for {dateFilter}
          </p>

          <h3 className="text-xl font-black tracking-tighter">
            Total Sales: ₹
            {totalFilteredSales.toLocaleString()}
          </h3>
        </div>

        <div className="text-right">
          <p className="text-[10px] font-black uppercase tracking-widest opacity-80">
            Bills Found
          </p>

          <h3 className="text-xl font-black tracking-tighter">
            {filteredOrders.length}
          </h3>
        </div>
      </div>

      <button type="button" className="self-start text-xs font-bold text-blue-700" onClick={() => {
        setArchived(!archived);
        setDateFilter('All');
        setStatusFilter('All');
        setPaymentFilter('All');
        setSearchTerm('');
      }}>{archived ? 'Back to orders' : 'View archived orders'}</button>

      {/* SEARCH / FILTER */}
      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] xl:grid-cols-[minmax(220px,1fr)_auto_auto] gap-3 bg-white p-3 sm:p-3 rounded-xl border border-slate-200 shadow-sm flex-shrink-0">

        <div className="relative sm:col-start-1 sm:row-start-1 xl:col-span-1 xl:row-start-auto">
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            size={16}
          />

          <input
            type="text"
            placeholder="Search Bill No / Mobile"
            className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-10 pr-4 py-2 text-[10px] font-black uppercase outline-none focus:ring-2 focus:ring-blue-500/20"
            value={searchTerm}
            onChange={(e) =>
              setSearchTerm(
                e.target.value
              )
            }
          />
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto custom-scrollbar min-w-0 sm:col-span-2 sm:col-start-1 sm:row-start-2 xl:col-span-1 xl:row-start-auto">
          {[
            'Today',
            '1 Month',
            '2 Months',
            '4 Months',
            'Full Year',
            'All'
          ].map((value) => (
            <button
              key={value}
              onClick={() =>
                setDateFilter(value)
              }
              className={cn(
                'px-2.5 sm:px-3 py-1.5 rounded-lg text-[8px] sm:text-[9px] font-black uppercase whitespace-nowrap transition-all border',
                dateFilter === value
                  ? 'bg-blue-600 text-white border-blue-600 shadow-md'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              )}
            >
              {value}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto custom-scrollbar min-w-0 sm:col-start-2 sm:row-start-1 xl:col-start-auto xl:row-start-auto">
          <span className="text-[9px] sm:text-[10px] font-black text-slate-400 uppercase tracking-widest">
            Pay:
          </span>

          {[
            'All',
            'Cash',
            'UPI',
            'COD', 'Online', 'Self-Checkout'
          ].map((value) => (
            <button
              key={value}
              onClick={() =>
                setPaymentFilter(value)
              }
              className={cn(
                'px-2 sm:px-3 py-1.5 text-[8px] sm:text-[9px] rounded-lg font-black uppercase transition-all border whitespace-nowrap',
                paymentFilter === value
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-white text-slate-600 border-slate-200'
              )}
            >
              {value}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto custom-scrollbar sm:col-span-2 xl:col-span-3">
          <span className="text-[9px] sm:text-[10px] font-black text-slate-400 uppercase tracking-widest">
            Status:
          </span>
          {[
            ['All', 'All'],
            ['Pending', 'pending'],
            ['Confirmed', 'confirmed'],
            ['Packed', 'packed'],
            ['Out', 'out_for_delivery'],
            ['Delivered', 'delivered'],
            ['Cancelled', 'cancelled']
          ].map(([label, value]) => (
            <button
              key={value}
              onClick={() => setStatusFilter(value)}
              className={cn(
                'px-2.5 sm:px-3 py-1.5 rounded-lg text-[8px] sm:text-[9px] font-black uppercase whitespace-nowrap transition-all border',
                statusFilter === value
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200'
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* ORDER TABLE */}
      <div className="hidden md:flex flex-1 min-h-[10rem] bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm flex-col">
        <div className="flex-1 min-h-0 overflow-auto custom-scrollbar">

          <table className="w-full min-w-[640px] table-fixed text-left border-collapse">

            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="border-b border-slate-200">

                <th className="w-[11%] px-3 py-2.5 text-[9px] font-black text-slate-800 uppercase tracking-widest">
                  Bill #
                </th>

                <th className="w-[22%] px-3 py-2.5 text-[9px] font-black text-slate-800 uppercase tracking-widest">
                  Customer / Mobile
                </th>

                <th className="w-[30%] px-3 py-2.5 text-[9px] font-black text-slate-800 uppercase tracking-widest">
                  Order Items
                </th>

                <th className="w-[12%] px-3 py-2.5 text-[9px] font-black text-slate-800 uppercase tracking-widest">
                  Amount
                </th>

                <th className="w-[12%] px-3 py-2.5 text-[9px] font-black text-slate-800 uppercase tracking-widest">
                  Method
                </th>

                <th className="w-[13%] px-3 py-2.5 text-[9px] font-black text-slate-800 uppercase tracking-widest text-right">
                  Actions
                </th>

              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">

              {filteredOrders.length > 0 ? (

                filteredOrders.map(
                  (order, index) => (
                    <tr
                      key={order.id}
                      className="hover:bg-blue-50/50 transition-colors"
                    >

                      <td className="px-3 py-2 font-black text-blue-700 text-[10px]">
                        #
                        {order.order_number ||
                          order.order_no ||
                          order.id ||
                          index + 1} {isOnline(order) && '· Online'}
                      </td>

                      <td className="px-3 py-2">

                        <p className="text-xs font-bold text-slate-800 leading-tight">
                          {order.user_mobile ||
                            order.customer_phone ||
                            'No mobile'}
                        </p>

                        <p className="text-[10px] text-slate-500 font-bold uppercase mt-1">
                          {order.customer_name ||
                            'Walk-in'}
                        </p>

                      </td>

                      <td className="px-3 py-2 max-w-[280px]">

                        <p
                          className="text-[11px] font-bold text-slate-700 uppercase truncate"
                          title={
                            orderItemSummaries[
                              order.id
                            ] || ''
                          }
                        >
                          {orderItemSummaries[
                            order.id
                          ] || 'No item details'}
                        </p>

                      </td>

                      <td className="px-3 py-2 text-[10px] font-black text-slate-800 whitespace-nowrap">
                        ₹
                        {Number(
                          order.total_amount ||
                            order.total ||
                            0
                        )}
                      </td>

                      <td className="px-3 py-2">

                        <span
                          className={cn(
                            'text-[8px] font-black uppercase tracking-widest px-2 py-1 rounded border',
                            String(
                              order.payment_method ||
                                'Cash'
                            ).toLowerCase() ===
                              'cash'
                              ? 'bg-orange-50 text-orange-600 border-orange-100'
                              : 'bg-blue-50 text-blue-600 border-blue-100'
                          )}
                        >
                          {order.payment_method ||
                            order.payment_mode ||
                            'Cash'}
                        </span>

                      </td>

                      <td className="px-3 py-2 text-right whitespace-nowrap space-x-1">

                        <button
                          onClick={() =>
                            setSelectedOrder(
                              order
                            )
                          }
                          className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-all"
                        >
                          <Eye size={14} />
                        </button>

                        <button
                          onClick={() =>
                            printOrderBill(
                              order
                            )
                          }
                          className="p-1.5 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-md transition-all"
                        >
                          <Printer size={14} />
                        </button>

                        {archiveButton(order)}

                      </td>

                    </tr>
                  )
                )

              ) : (

                <tr>
                  <td
                    colSpan="6"
                    className="px-4 py-20 text-center text-slate-400 font-black uppercase text-[10px] tracking-widest"
                  >
                    No orders found for this selection
                  </td>
                </tr>

              )}

            </tbody>

          </table>

        </div>
      </div>

      {/* MOBILE ORDER LIST */}
      <div className="md:hidden flex-1 min-h-0 overflow-y-auto space-y-3 pb-3 custom-scrollbar">
        {filteredOrders.length > 0 ? filteredOrders.map((order, index) => {
          const status = getOrderStatus(order);
          const orderNumber = order.order_number || order.order_no || order.id || index + 1;
          const mobile = order.user_mobile || order.customer_phone || order.customer_mobile || 'No mobile';
          const items = orderItemSummaries[order.id] || 'No item details';
          const amount = Number(order.total_amount || order.total || 0);

          return (
            <article
              key={order.id}
              className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedOrder(order)}
                  className="min-w-0 text-left"
                >
                  <p className="text-[10px] font-black uppercase tracking-widest text-blue-600">
                    #{orderNumber} {isOnline(order) && '· Online'}
                  </p>
                  <h3 className="mt-1 text-base font-black text-slate-900 truncate">
                    {mobile}
                  </h3>
                  <p className="text-xs font-bold text-slate-500 truncate">
                    {order.customer_name || 'Walk-in'}
                  </p>
                </button>
                <span className={cn(
                  'shrink-0 rounded-full border px-2.5 py-1 text-[9px] font-black uppercase tracking-wider',
                  getOrderStatusStyle(status)
                )}>
                  {status.replaceAll('_', ' ')}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setSelectedOrder(order)}
                className="mt-3 w-full rounded-xl bg-slate-50 px-3 py-2.5 text-left"
              >
                <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Order items</p>
                <p className="mt-1 line-clamp-2 text-xs font-bold leading-5 text-slate-700">{items}</p>
              </button>

              <div className="mt-3 flex items-center justify-between">
                <div>
                  <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Amount</p>
                  <p className="mt-0.5 text-lg font-black text-slate-900">₹{amount.toLocaleString()}</p>
                </div>
                {archiveButton(order)}
                <button
                  type="button"
                  onClick={() => setSelectedOrder(order)}
                  className="rounded-xl bg-blue-600 px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-white"
                >
                  View / Update
                </button>
              </div>
            </article>
          );
        }) : (
          <div className="rounded-2xl border border-slate-200 bg-white py-16 text-center">
            <Package className="mx-auto text-slate-300" size={32} />
            <p className="mt-3 text-[10px] font-black uppercase tracking-widest text-slate-400">
              No orders found
            </p>
          </div>
        )}
      </div>

      {/* ORDER DETAIL MODAL */}
      <AnimatePresence>

        {selectedOrder && (

          <div className="fixed inset-0 z-[400] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">

            <motion.div
              initial={{
                scale: 0.95,
                opacity: 0
              }}
              animate={{
                scale: 1,
                opacity: 1
              }}
              exit={{
                scale: 0.95,
                opacity: 0
              }}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col"
            >

              {/* HEADER */}
              <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">

                <div>

                  <h3 className="text-sm font-black text-slate-800 uppercase tracking-tighter">
                    {isEditing
                      ? 'Edit Bill'
                      : 'Order Details'}
                    : #
                    {selectedOrder.order_number ||
                      selectedOrder.id}
                  </h3>

                  <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">
                    {selectedOrder.created_at
                      ? new Date(
                          selectedOrder.created_at
                        ).toLocaleString()
                      : ''}
                  </p>

                </div>

                <div className="flex items-center gap-2">

                  {!isEditing && (
                    <button
                      onClick={() => openReturnModal(selectedOrder)}
                      className="flex items-center gap-2 px-3 py-1.5 bg-orange-50 text-orange-700 rounded-lg text-[10px] font-black uppercase border border-orange-100"
                    >
                      <Undo2 size={12} />
                      Process Return
                    </button>
                  )}

                  {!isEditing && (
                    <button
                      onClick={() =>
                        setIsEditing(true)
                      }
                      className="flex items-center gap-2 px-3 py-1.5 bg-blue-50 text-blue-700 rounded-lg text-[10px] font-black uppercase border border-blue-100"
                    >
                      <Edit2 size={12} />
                      Edit Bill
                    </button>
                  )}

                  <button
                    onClick={() => {
                      setSelectedOrder(
                        null
                      );
                      setIsEditing(false);
                    }}
                    className="p-2 hover:bg-white rounded-lg border border-slate-200 transition-all"
                  >
                    <X size={18} />
                  </button>

                </div>
              </div>

              {/* BODY */}
              <div className="flex-1 overflow-y-auto p-6 space-y-6">

                {isEditing ? (

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 space-y-4">

                      <h4 className="text-[10px] font-black text-blue-700 uppercase tracking-widest">
                        Customer Info
                      </h4>

                      <div>
                        <label className="text-[9px] font-black text-slate-400 uppercase mb-1 block">
                          Name
                        </label>

                        <input
                          type="text"
                          value={
                            editFormData.customer_name ??
                            ''
                          }
                          onChange={(e) =>
                            setEditFormData({
                              ...editFormData,
                              customer_name:
                                e.target.value
                            })
                          }
                          className="w-full bg-white border border-slate-200 rounded px-3 py-1.5 text-[10px] font-bold"
                        />
                      </div>

                      <div>
                        <label className="text-[9px] font-black text-slate-400 uppercase mb-1 block">
                          Mobile
                        </label>

                        <input
                          type="text"
                          value={
                            editFormData.user_mobile ??
                            editFormData.customer_phone ??
                            ''
                          }
                          onChange={(e) =>
                            setEditFormData({
                              ...editFormData,
                              user_mobile:
                                e.target.value
                            })
                          }
                          className="w-full bg-white border border-slate-200 rounded px-3 py-1.5 text-[10px] font-bold"
                        />
                      </div>

                      <div>
                        <label className="text-[9px] font-black text-slate-400 uppercase mb-1 block">
                          Address
                        </label>

                        <textarea
                          value={
                            editFormData.delivery_address ??
                            editFormData.shipping_address ??
                            ''
                          }
                          onChange={(e) =>
                            setEditFormData({
                              ...editFormData,
                              delivery_address:
                                e.target.value
                            })
                          }
                          className="w-full bg-white border border-slate-200 rounded px-3 py-1.5 text-[10px] font-bold h-20"
                        />
                      </div>

                    </div>

                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 space-y-4">

                      <h4 className="text-[10px] font-black text-blue-700 uppercase tracking-widest">
                        Billing Info
                      </h4>

                      <div>
                        <label className="text-[9px] font-black text-slate-400 uppercase mb-1 block">
                          Total Amount
                        </label>

                        <input
                          type="number"
                          value={
                            editFormData.total_amount ??
                            0
                          }
                          onChange={(e) =>
                            setEditFormData({
                              ...editFormData,
                              total_amount:
                                Number(
                                  e.target.value
                                )
                            })
                          }
                          className="w-full bg-white border border-slate-200 rounded px-3 py-1.5 text-[10px] font-bold font-mono"
                        />
                      </div>

                      <div>
                        <label className="text-[9px] font-black text-slate-400 uppercase mb-1 block">
                          Payment Method
                        </label>

                        <select
                          value={
                            editFormData.payment_method ??
                            'Cash'
                          }
                          onChange={(e) =>
                            setEditFormData({
                              ...editFormData,
                              payment_method:
                                e.target.value
                            })
                          }
                          className="w-full bg-white border border-slate-200 rounded px-3 py-1.5 text-[10px] font-black uppercase"
                        >
                          <option value="Cash">
                            Cash
                          </option>
                          <option value="UPI">
                            UPI
                          </option>
                          <option value="Online">
                            Online
                          </option>
                          <option value="Credit">
                            Credit
                          </option>
                        </select>
                      </div>

                      <div>
                        <label className="text-[9px] font-black text-slate-400 uppercase mb-1 block">
                          Payment Status
                        </label>

                        <select
                          value={
                            editFormData.payment_status ??
                            'pending'
                          }
                          onChange={(e) =>
                            setEditFormData({
                              ...editFormData,
                              payment_status:
                                e.target.value
                            })
                          }
                          className="w-full bg-white border border-slate-200 rounded px-3 py-1.5 text-[10px] font-black uppercase"
                        >
                          <option value="paid">
                            Paid
                          </option>
                          <option value="pending">
                            Pending
                          </option>
                          <option value="unpaid">
                            Unpaid
                          </option>
                        </select>
                      </div>

                    </div>

                  </div>

                ) : (

                  <>
                    {/* CUSTOMER / PAYMENT */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

                      <div className="space-y-4">

                        <div className="bg-slate-50 p-4 rounded-xl border border-slate-100">

                          <h4 className="text-[10px] font-black text-blue-700 uppercase tracking-widest mb-3 flex items-center gap-2">
                            <User size={12} />
                            Customer Info
                          </h4>

                          <p className="text-[11px] font-black text-slate-800 uppercase">
                            {selectedOrder.customer_name ||
                              'Walk-in Customer'}
                          </p>

                          <p className="text-[10px] font-bold text-slate-500 mt-1">
                            Mobile:{' '}
                            {selectedOrder.user_mobile ||
                              selectedOrder.customer_phone ||
                              'Not provided'}
                          </p>

                        </div>

                        <div className="bg-slate-50 p-4 rounded-xl border border-slate-100">

                          <h4 className="text-[10px] font-black text-blue-700 uppercase tracking-widest mb-3 flex items-center gap-2">
                            <MapPin size={12} />
                            Address
                          </h4>

                          <p className="text-[10px] font-bold text-slate-600 leading-relaxed italic">
                            {selectedOrder.delivery_address ||
                              selectedOrder.shipping_address ||
                              'No address provided'}
                          </p>

                        </div>

                      </div>

                      <div className="space-y-4">

                        <div className="bg-slate-50 p-4 rounded-xl border border-slate-100">

                          <h4 className="text-[10px] font-black text-blue-700 uppercase tracking-widest mb-3 flex items-center gap-2">
                            <CreditCard size={12} />
                            Payment Details
                          </h4>

                          <div className="flex justify-between items-center mb-2">

                            <span className="text-[9px] font-black text-slate-400 uppercase">
                              Method:
                            </span>

                            <span className="text-[10px] font-black text-slate-800 uppercase">
                              {selectedOrder.payment_method ||
                                selectedOrder.payment_mode ||
                                'Cash'}
                            </span>

                          </div>

                          <div className="flex justify-between items-center">

                            <span className="text-[9px] font-black text-slate-400 uppercase">
                              Status:
                            </span>

                            <span className="text-[8px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                              {selectedOrder.payment_status ||
                                'pending'}
                            </span>

                          </div>

                        </div>

                        <div className="bg-blue-50 p-4 rounded-xl border border-blue-100">

                          <h4 className="text-[10px] font-black text-blue-700 uppercase tracking-widest mb-3 flex items-center gap-2">
                            <Truck size={12} />
                            Logistics Status
                          </h4>

                          <select
                            value={
                              selectedOrder.order_status ??
                              selectedOrder.status ??
                              'pending'
                            }
                            onChange={(e) =>
                              updateStatus(
                                selectedOrder.id,
                                e.target.value
                              )
                            }
                            className="w-full bg-white border border-blue-200 rounded-lg px-3 py-2 text-[10px] font-black uppercase tracking-widest text-blue-700"
                          >
                            {statusOptions(selectedOrder).map(value => (
                              <option key={value} value={value}>{value.replaceAll('_',' ')}</option>
                            ))}
                          </select>

                        </div>

                      </div>

                    </div>

                    {/* ITEMS */}
                    <div className="border border-slate-100 rounded-xl overflow-hidden">

                      <table className="w-full text-left">

                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-100">

                            <th className="px-4 py-2 text-[9px] font-black text-slate-400 uppercase tracking-widest">
                              Product
                            </th>

                            <th className="px-4 py-2 text-[9px] font-black text-slate-400 uppercase tracking-widest text-center">
                              Qty
                            </th>

                            <th className="px-4 py-2 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">
                              Rate
                            </th>

                            <th className="px-4 py-2 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">
                              Total
                            </th>

                          </tr>
                        </thead>

                        <tbody className="divide-y divide-slate-50">

                          {loadingItems ? (

                            <tr>
                              <td
                                colSpan="4"
                                className="px-4 py-8 text-center"
                              >
                                <RefreshCw
                                  className="animate-spin mx-auto text-blue-500"
                                  size={20}
                                />
                              </td>
                            </tr>

                          ) : orderItems.length === 0 ? (

                            <tr>
                              <td
                                colSpan="4"
                                className="px-4 py-8 text-center text-[10px] font-black text-slate-400 uppercase"
                              >
                                No item details found for this order
                              </td>
                            </tr>

                          ) : (

                            orderItems.map(
                              (item) => {

                                const image =
                                  getValidImageUrl(
                                    item
                                  );

                                return (
                                  <tr
                                    key={
                                      item.id
                                    }
                                  >

                                    <td className="px-4 py-3">

                                      <div className="flex items-center gap-3">

                                        {image ? (

                                          <img
                                            src={image}
                                            alt={
                                              item.product_name
                                            }
                                            className="w-10 h-10 rounded-lg object-contain border border-slate-100 bg-white"
                                          />

                                        ) : (

                                          <div className="w-10 h-10 rounded-lg border border-slate-100 bg-slate-50 flex items-center justify-center text-slate-300">
                                            <Package
                                              size={16}
                                            />
                                          </div>

                                        )}

                                        <div>

                                          <span className="text-[10px] font-bold text-slate-700 uppercase">
                                            {
                                              item.product_name
                                            }
                                          </span>

                                          <span className="block text-[8px] font-bold text-slate-400 mt-1">
                                            ID:{' '}
                                            {
                                              item.product_id
                                            }
                                          </span>

                                        </div>

                                      </div>

                                    </td>

                                    <td className="px-4 py-3 text-center text-[10px] font-black text-slate-800">
                                      {
                                        item.quantity
                                      }
                                    </td>

                                    <td className="px-4 py-3 text-right text-[10px] font-bold text-slate-600">
                                      ₹
                                      {Number(
                                        item.rate ||
                                          0
                                      ).toFixed(2)}
                                    </td>

                                    <td className="px-4 py-3 text-right text-[10px] font-black text-slate-800">
                                      ₹
                                      {Number(
                                        item.total ||
                                          0
                                      ).toFixed(2)}
                                    </td>

                                  </tr>
                                );
                              }
                            )

                          )}

                        </tbody>

                      </table>

                    </div>

                    {/* TOTALS */}
                    <div className="flex justify-end">

                      <div className="w-full md:w-64 space-y-2 bg-slate-50 p-4 rounded-xl border border-slate-100">

                        <div className="flex justify-between text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                          <span>
                            Subtotal:
                          </span>

                          <span>
                            ₹
                            {Number(
                              selectedOrder.subtotal ??
                                selectedOrder.total_amount ??
                                0
                            ).toFixed(2)}
                          </span>
                        </div>

                        <div className="flex justify-between text-[10px] font-bold text-emerald-600 uppercase tracking-widest">
                          <span>
                            Discount:
                          </span>

                          <span>
                            -₹
                            {Number(
                              selectedOrder.discount ||
                                0
                            ).toFixed(2)}
                          </span>
                        </div>

                        <div className="flex justify-between text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                          <span>
                            Delivery:
                          </span>

                          <span>
                            +₹
                            {Number(
                              selectedOrder.delivery_charge ||
                                0
                            ).toFixed(2)}
                          </span>
                        </div>

                        <div className="pt-2 border-t border-slate-200 flex justify-between text-sm font-black text-slate-800 uppercase tracking-tighter">

                          <span>
                            Grand Total:
                          </span>

                          <span>
                            ₹
                            {Number(
                              selectedOrder.total_amount ??
                                selectedOrder.total ??
                                0
                            ).toFixed(2)}
                          </span>

                        </div>

                        {paymentRows(selectedOrder).map(([label, value]) => (
                          <div key={label} className="flex justify-between text-xs font-bold">
                            <span>{label}</span><span>{value}</span>
                          </div>
                        ))}

                      </div>

                    </div>
                  </>

                )}

              </div>

              {/* FOOTER */}
              <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-3">

                {isEditing ? (

                  <>
                    <button
                      onClick={() =>
                        setIsEditing(false)
                      }
                      className="px-6 py-2 bg-white border border-slate-200 rounded-xl text-[10px] font-black uppercase tracking-widest"
                    >
                      Cancel
                    </button>

                    <button
                      onClick={
                        handleEditSave
                      }
                      className="px-6 py-2 bg-emerald-600 text-white rounded-xl text-[10px] font-black uppercase tracking-widest"
                    >
                      Save Changes
                    </button>
                  </>

                ) : (

                  <>
                    <button
                      onClick={() =>
                        setSelectedOrder(
                          null
                        )
                      }
                      className="px-6 py-2 bg-white border border-slate-200 rounded-xl text-[10px] font-black uppercase tracking-widest"
                    >
                      Close
                    </button>

                    <button
                      onClick={() =>
                        printOrderBill(
                          selectedOrder,
                          orderItems
                        )
                      }
                      className="px-6 py-2 bg-blue-700 text-white rounded-xl text-[10px] font-black uppercase tracking-widest flex items-center gap-2"
                    >
                      <Printer size={14} />
                      Print Receipt
                    </button>
                  </>

                )}

              </div>

            </motion.div>

          </div>

        )}

      </AnimatePresence>

      {/* RETURN MODAL */}
      <AnimatePresence>

        {showReturnModal &&
          selectedOrder && (

            <div className="fixed inset-0 z-[500] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">

              <motion.div
                initial={{
                  scale: 0.95,
                  opacity: 0
                }}
                animate={{
                  scale: 1,
                  opacity: 1
                }}
                exit={{
                  scale: 0.95,
                  opacity: 0
                }}
                className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden"
              >

                <div className="p-4 bg-orange-50 border-b border-orange-200 flex items-center justify-between">

                  <h3 className="text-sm font-black text-orange-800 uppercase tracking-tighter">
                    Return Sale Items
                  </h3>

                  <button
                    disabled={returnSubmitting}
                    onClick={() => setShowReturnModal(false)}
                    className="p-2 hover:bg-orange-100 rounded-lg"
                  >
                    <X size={18} />
                  </button>

                </div>

                <form
                  onSubmit={
                    handleReturnOrder
                  }
                  className="p-6 space-y-6"
                >
                  <div className="bg-orange-50 p-4 rounded-xl border border-orange-100">

                    <div className="flex items-center gap-3 mb-2">

                      <span className="text-[9px] font-black text-slate-500 uppercase">
                        Order #:
                      </span>

                      <span className="text-[11px] font-black text-slate-800">
                        {selectedOrder.order_number ||
                          selectedOrder.id}
                      </span>

                    </div>

                    <div className="flex items-center gap-3">

                      <span className="text-[9px] font-black text-slate-500 uppercase">
                        Total Amount:
                      </span>

                      <span className="text-[13px] font-black text-orange-700">
                        ₹{returnAmountPreview.toFixed(2)} estimated
                      </span>

                    </div>

                  </div>

                  {returnLoading ? (
                    <p className="text-sm text-slate-500">Loading authoritative returnable quantities…</p>
                  ) : (
                    <div className="max-h-60 space-y-3 overflow-y-auto">
                      {returnableItems.map((item) => (
                        <div key={item.order_item_id} className="rounded-xl border border-slate-200 p-3">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="text-xs font-black text-slate-800">{item.product_name}</p>
                              <p className="text-[10px] text-slate-500">
                                Sold {item.sold_quantity} · previously returned {item.returned_quantity} · remaining {item.remaining_quantity}
                              </p>
                            </div>
                            <label className="text-[10px] font-bold text-slate-600">
                              Return qty
                              <input
                                type="number"
                                min="0"
                                max={item.remaining_quantity}
                                step="0.001"
                                value={item.return_quantity}
                                disabled={returnSubmitting || Number(item.remaining_quantity) <= 0}
                                onChange={(event) => {
                                  const value = event.target.value;
                                  setReturnableItems((items) => items.map((row) => (
                                    row.order_item_id === item.order_item_id
                                      ? { ...row, return_quantity: value }
                                      : row
                                  )));
                                }}
                                className="mt-1 block w-24 rounded-lg border border-slate-200 px-2 py-1 text-xs"
                              />
                            </label>
                          </div>
                          <label className="mt-2 flex items-center gap-2 text-[10px] font-semibold text-slate-600">
                            <input
                              type="checkbox"
                              checked={item.restockable}
                              disabled={returnSubmitting || Number(item.remaining_quantity) <= 0}
                              onChange={(event) => {
                                const checked = event.target.checked;
                                setReturnableItems((items) => items.map((row) => (
                                  row.order_item_id === item.order_item_id
                                    ? { ...row, restockable: checked }
                                    : row
                                )));
                              }}
                            />
                            Item is inspected and resellable (restock)
                          </label>
                        </div>
                      ))}
                      {!returnableItems.length && (
                        <p className="text-xs text-slate-500">No returnable items were found for this order.</p>
                      )}
                    </div>
                  )}

                  <div>

                    <label className="text-[9px] font-black text-slate-800 uppercase tracking-widest ml-1">
                      Reason for Return
                    </label>

                    <textarea
                      disabled={returnSubmitting || returnResult !== null}
                      value={
                        returnReason
                      }
                      onChange={(e) =>
                        setReturnReason(
                          e.target.value
                        )
                      }
                      placeholder="Enter reason for return..."
                      required
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold outline-none h-24 resize-none"
                    />

                  </div>

                  <div className="flex justify-end gap-3">

                    <button
                      type="button"
                      disabled={returnSubmitting}
                      onClick={() => setShowReturnModal(false)}
                      className="px-6 py-2 bg-white border border-slate-200 rounded-xl text-[10px] font-black uppercase tracking-widest"
                    >
                      Cancel
                    </button>

                    <button
                      type="submit"
                      disabled={returnLoading || returnSubmitting || !returnableItems.length || returnResult !== null}
                      className="px-6 py-2 bg-orange-700 text-white rounded-xl text-[10px] font-black uppercase tracking-widest disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {returnSubmitting ? 'Processing…' : 'Submit Return'}
                    </button>

                  </div>

                  {returnError && (
                    <p role="alert" className="mx-6 mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
                      {returnError}
                    </p>
                  )}
                  {returnResult && (
                    <p role="status" className="mx-6 mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">
                      Return #{returnResult.return_id} accepted by the backend for {Number(returnResult.refund_amount || 0).toFixed(2)}. Refund status: {returnResult.refund_status}. This confirms only a refund request; it does not confirm money transfer.
                    </p>
                  )}
                </form>

              </motion.div>

            </div>

          )}

      </AnimatePresence>

    </div>
  );
}