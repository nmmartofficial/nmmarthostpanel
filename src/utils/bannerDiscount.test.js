import test from 'node:test';
import assert from 'node:assert/strict';
import {buildBannerActionFields} from './bannerActions.js';
import {parseBannerDiscount,decodeBannerDiscount,countBannerDiscountMatches} from './bannerDiscount.js';

test('saves and reopens arbitrary app discount actions without old links', () => {
  for (const [discountMode, discountPercent, value] of [['minimum','20%','minimum:20'], ['minimum','33','minimum:33'],['exact','47.50','exact:47.5'],['minimum','100','minimum:100']]) {
    const result = buildBannerActionFields({ linkType:'discount',discountMode,discountPercent,categoryId:99,targetUrl:'https://invalid.example' });
    assert.deepEqual(result,{link_type:'discount',link_id:value,linked_product_id:null,action_type:'discount',action_value:value,link_url:null});
    assert.deepEqual(decodeBannerDiscount(result.action_value),{mode:discountMode,percent:Number(discountPercent.replace('%',''))});
  }
  for(const value of ['',0,101,-20,'33xyz','20:33','33&categoryId=5']) assert.equal(parseBannerDiscount('minimum',value),null);
});
test('keeps category, brand, and product action fields unchanged', () => {
  for (const [linkType, options] of [['category',{categoryId:42}],['brand',{brandId:42}]]) {
    assert.deepEqual(buildBannerActionFields({linkType,...options}),
      {link_type:linkType,link_id:'42',linked_product_id:null,action_type:linkType,action_value:'42',link_url:null});
  }
  const product = buildBannerActionFields({linkType:'product',productIds:[4,7]});
  assert.equal(product.link_id,'["4","7"]');assert.equal(product.action_value,'4');
});
test('counts only eligible in-stock items using the actual app price rule', () => {
  const row = (sale_rate, overrides={}) => ({mrp:100,sale_rate,stock:1,is_active:true,is_deleted:false,hsn_code:'1006',gst_percent:0,...overrides});
  const products=[row(67),row(68),row(50),row(60,{stock:0}),row(60,{hsn_code:'0'}),row(60,{gst_percent:null}),row(100,{discount_percent:40}),row(52.5),row(52.5,{is_deleted:true})];
  assert.equal(countBannerDiscountMatches(products,{mode:'minimum',percent:33}),4);
  assert.equal(countBannerDiscountMatches(products,{mode:'exact',percent:47.5}),1);
  assert.equal(countBannerDiscountMatches(products,{mode:'minimum',percent:20}),5);
});
