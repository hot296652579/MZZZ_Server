/** 与客户端 RechargeGoodsConfig 的售价和到账金币一致。 */
export interface RechargeGoods {
  goods_id: string;
  goods_name: string;
  price_yuan: number;
  gold: number;
}

export const RECHARGE_GOODS: RechargeGoods[] = [
  { goods_id: 'gold_100', goods_name: '100金币', price_yuan: 10, gold: 100 },
  { goods_id: 'gold_300', goods_name: '300金币', price_yuan: 30, gold: 300 },
  { goods_id: 'gold_500', goods_name: '500金币', price_yuan: 50, gold: 500 },
  { goods_id: 'gold_1000', goods_name: '1000金币', price_yuan: 100, gold: 1000 },
];

export function findRechargeGoods(id: string): RechargeGoods | null {
  return RECHARGE_GOODS.find((item) => item.goods_id === id) || null;
}
