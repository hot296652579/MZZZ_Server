/** 与客户端 TestAccounts 一致。验证码 888888。实名：1 成年、2 未成年。 */
export const TEST_CODE = '888888';

export interface TestAccountRow {
  uid: string;
  phone: string;
  name: string;
  realname_state: number;
  age_group: number;
  birth_month: string;
  gold: number;
  level: number;
}

const adult = { realname_state: 1, age_group: 3, birth_month: '1990-01' };
const minorUnder8 = { realname_state: 2, age_group: 0, birth_month: '2020-01' };
const minor8to16 = { realname_state: 2, age_group: 1, birth_month: '2014-06' };
const minor16to18 = { realname_state: 2, age_group: 2, birth_month: '2010-06' };

function row(index: number, name: string, gold: number, level: number, kind: typeof adult): TestAccountRow {
  const n = String(index).padStart(2, '0');
  return {
    uid: `test_${n}`,
    phone: `138000000${n}`,
    name,
    gold,
    level,
    ...kind,
  };
}

export const TEST_ACCOUNTS: TestAccountRow[] = [
  row(1, '空白1', 0, 1, adult),
  row(2, '空白2', 0, 1, adult),
  row(3, '空白3', 0, 1, adult),
  row(4, '成年高1', 99999, 30, adult),
  row(5, '成年高2', 99999, 30, adult),
  row(6, '成年高3', 99999, 30, adult),
  row(7, '成年中1', 5000, 15, adult),
  row(8, '成年中2', 5000, 15, adult),
  row(9, '成年中3', 5000, 15, adult),
  row(10, '成年低1', 100, 3, adult),
  row(11, '成年低2', 100, 3, adult),
  row(12, '成年低3', 100, 3, adult),
  row(13, '未成年高1', 99999, 30, minorUnder8),
  row(14, '未成年高2', 99999, 30, minor8to16),
  row(15, '未成年高3', 99999, 30, minor16to18),
  row(16, '未成年中1', 5000, 15, minorUnder8),
  row(17, '未成年中2', 5000, 15, minor8to16),
  row(18, '未成年中3', 5000, 15, minor16to18),
  row(19, '未成年低1', 100, 3, minorUnder8),
  row(20, '未成年低2', 100, 3, minor8to16),
  row(21, '未成年低3', 100, 3, minor16to18),
];

export function findTestAccount(phone: string): TestAccountRow | null {
  return TEST_ACCOUNTS.find((item) => item.phone === phone) || null;
}

/** 与客户端 HandBookConfig 的 id 一致。高级测试号登录时全部解锁。 */
export const ALL_HANDBOOK_IDS = [
  'Key_normal',
  'Magnetic',
  'ScrewKnife',
  'Brush',
  'Clamp',
  'qiqiu_2',
  'Battery',
  'FootBall',
  'Loupe',
  'Paper15',
  'Wood',
  'Fragment_1',
];

/** 高级测试号：成年高、未成年高，关卡进度是 30。 */
export function isHighTestAccount(row: TestAccountRow): boolean {
  return row.level >= 30;
}
