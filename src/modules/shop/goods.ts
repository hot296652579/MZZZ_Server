/** 与客户端 ShopGoodsConfig 的价格、限购、效果一致。图标不下发。 */
export interface ShopGoods {
  goods_id: string;
  goods_name: string;
  coin_price: number;
  daily_limit: number;
  effect_type: 'hint_card' | 'reset_ticket' | 'skin';
}

export const SHOP_GOODS: ShopGoods[] = [
  { goods_id: 'hint_card', goods_name: '提示卡', coin_price: 50, daily_limit: 3, effect_type: 'hint_card' },
  { goods_id: 'reset_ticket', goods_name: '重置券', coin_price: 100, daily_limit: 3, effect_type: 'reset_ticket' },
  { goods_id: 'hat_mazi', goods_name: '探险帽', coin_price: 150, daily_limit: 0, effect_type: 'skin' },
  { goods_id: 'decor_chapter', goods_name: '小屋装饰', coin_price: 200, daily_limit: 0, effect_type: 'skin' },
];

export function findGoods(id: string): ShopGoods | null {
  return SHOP_GOODS.find((item) => item.goods_id === id) || null;
}
