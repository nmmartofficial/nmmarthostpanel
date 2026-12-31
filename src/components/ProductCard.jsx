import React, { memo } from 'react';
import { cn } from '../utils/helpers';
import { formatCurrency } from '../utils/pos';
import { getCartUnitPrice } from '../utils/pos/calculations';

const ProductCard = memo(({ product, addToCart, isSelected, isTouchMode, showPrice = false, fontScale = 1, allowNegativeStock = false }) => {
  const name = product.itname || product.name || product.item_name || 'Unnamed item';
  const packSize = product.pack_size
    || product.package_size
    || product.unitcode
    || product.unit_name
    || product.unit
    || product.net_weight
    || '';
  const stockValue = product.stock ?? product.available_stock ?? product.availstock;
  const stock = stockValue == null || stockValue === '' ? null : Number(stockValue);
  const unavailable = Number.isFinite(stock) && stock <= 0;
  const saleRate = getCartUnitPrice(product);
  const disabled = (!allowNegativeStock && unavailable) || saleRate === null || product.is_active === false || product.is_deleted === true;

  return (
    <button
      type="button"
      onClick={() => addToCart(product)}
      disabled={disabled}
      style={{ fontSize: `calc(12px * ${fontScale})` }}
      aria-label={`${name}${packSize ? ` ${packSize}` : ''}${unavailable ? (allowNegativeStock ? ', stock ' + stock + ', sale allowed' : ', out of stock') : ''}${saleRate === null ? ', price unavailable' : ''}`}
      className={cn(
        'touch-sale-item-tile flex flex-col gap-1 min-h-[var(--pos-product-min-height,64px)] min-w-0 items-center justify-center rounded-lg border px-2 py-2 text-center font-bold leading-snug transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500',
        isTouchMode ? 'text-xs sm:text-sm' : 'text-xs',
        isSelected
          ? 'border-blue-600 bg-blue-50 text-blue-900 ring-1 ring-blue-300'
          : 'border-blue-100 bg-white text-slate-800 hover:border-blue-400 hover:bg-blue-50',
        disabled && 'cursor-not-allowed opacity-50'
      )}
      title={saleRate === null ? 'Price unavailable' : unavailable ? (allowNegativeStock ? 'Stock ' + stock + ' · sale allowed' : 'Out of stock') : undefined}
    >
      <span className="touch-sale-tile-content flex min-w-0 flex-col items-center gap-1">
        <span className="touch-sale-tile-name line-clamp-2 break-words" title={name}>{name}</span>
        {packSize && <span className="touch-sale-tile-pack">{packSize}</span>}
        {allowNegativeStock && unavailable && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">Stock {stock}</span>}
      </span>
      {showPrice && <span className="touch-sale-tile-price text-[10px] font-black tabular-nums text-blue-800">
        {saleRate === null ? 'Price unavailable' : formatCurrency(saleRate)}
      </span>}
    </button>
  );
});

ProductCard.displayName = 'ProductCard';

export default ProductCard;
