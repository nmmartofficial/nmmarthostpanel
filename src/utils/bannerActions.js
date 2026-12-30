import { parseBannerDiscount } from './bannerDiscount.js';

export const buildBannerActionFields = ({ linkType, productIds = [], categoryId, brandId, targetUrl, discountMode, discountPercent }) => {
  if (linkType === 'discount') {
    const rule = parseBannerDiscount(discountMode, discountPercent);
    if (!rule) throw new Error('Enter a valid discount above 0% and up to 100%.');
    const value = `${rule.mode}:${rule.percent}`;
    return { link_type: 'discount', link_id: value, linked_product_id: null,
      action_type: 'discount', action_value: value, link_url: null };
  }

  if (linkType === 'product') {
    const uniqueProductIds = [...new Set(productIds.map((id) => String(id).trim()).filter(Boolean))];
    return {
      link_type: 'product',
      link_id: JSON.stringify(uniqueProductIds),
      linked_product_id: uniqueProductIds[0] || null,
      action_type: 'product',
      action_value: uniqueProductIds[0] || null,
      link_url: null
    };
  }

  if (linkType === 'category' || linkType === 'brand') {
    const id = String((linkType === 'brand' ? brandId : categoryId) || '').trim();
    return {
      link_type: linkType,
      link_id: id,
      linked_product_id: null,
      action_type: linkType,
      action_value: id,
      link_url: null
    };
  }

  if (linkType === 'url') {
    const url = String(targetUrl || '').trim();
    return {
      link_type: 'url',
      link_id: null,
      linked_product_id: null,
      action_type: 'url',
      action_value: url,
      link_url: url
    };
  }

  return {
    link_type: 'none',
    link_id: null,
    linked_product_id: null,
    action_type: 'none',
    action_value: null,
    link_url: null
  };
};
