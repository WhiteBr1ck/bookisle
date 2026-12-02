import type { DatabaseSync } from 'node:sqlite';
import type { AccountType, CategoryType } from '@bookisle/core';
import { newId } from '../utils/crypto.js';
import { nowIso } from '../utils/dates.js';

export interface SeedAccountDef {
  name: string;
  type: AccountType;
  icon: string;
  color: string;
}

export interface SeedCategoryDef {
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
}

export const DEFAULT_ACCOUNTS: SeedAccountDef[] = [
  { name: '现金', type: 'cash', icon: 'banknote', color: '#059669' },
  { name: '微信', type: 'wechat', icon: 'message-circle', color: '#16A34A' },
  { name: '支付宝', type: 'alipay', icon: 'smartphone', color: '#0284C7' },
  { name: '银行卡', type: 'bank', icon: 'credit-card', color: '#0F766E' },
];

export const DEFAULT_EXPENSE_CATEGORIES: SeedCategoryDef[] = [
  { name: '餐饮美食', type: 'expense', icon: 'utensils', color: '#E11D48' },
  { name: '交通出行', type: 'expense', icon: 'car', color: '#0284C7' },
  { name: '居家日用', type: 'expense', icon: 'home', color: '#0F766E' },
  { name: '购物消费', type: 'expense', icon: 'shopping-bag', color: '#9333EA' },
  { name: '休闲娱乐', type: 'expense', icon: 'gamepad-2', color: '#D97706' },
  { name: '医疗健康', type: 'expense', icon: 'heart-pulse', color: '#DC2626' },
  { name: '住宿旅行', type: 'expense', icon: 'luggage', color: '#0D9488' },
  { name: '教育学习', type: 'expense', icon: 'book-open', color: '#2563EB' },
  { name: '人情往来', type: 'expense', icon: 'gift', color: '#DB2777' },
  { name: '其他支出', type: 'expense', icon: 'ellipsis', color: '#64748B' },
];

export const DEFAULT_INCOME_CATEGORIES: SeedCategoryDef[] = [
  { name: '工资薪金', type: 'income', icon: 'briefcase', color: '#059669' },
  { name: '奖金补贴', type: 'income', icon: 'award', color: '#10B981' },
  { name: '理财收益', type: 'income', icon: 'trending-up', color: '#0F766E' },
  { name: '兼职副业', type: 'income', icon: 'laptop', color: '#0284C7' },
  { name: '退款返现', type: 'income', icon: 'rotate-ccw', color: '#0D9488' },
  { name: '其他收入', type: 'income', icon: 'coins', color: '#64748B' },
];

export interface SeededLedgerResources {
  accountsByName: Record<string, string>;
  expenseCategoriesByName: Record<string, string>;
  incomeCategoriesByName: Record<string, string>;
}

export function seedDefaultLedgerData(db: DatabaseSync, ledgerId: string): SeededLedgerResources {
  const ts = nowIso();
  const accountsByName: Record<string, string> = {};
  const expenseCategoriesByName: Record<string, string> = {};
  const incomeCategoriesByName: Record<string, string> = {};

  const insertAccount = db.prepare(
    `INSERT INTO accounts (
      id, ledger_id, name, type, initial_balance_cents, icon, color, sort_order, is_archived, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, 0, ?, ?)`
  );

  DEFAULT_ACCOUNTS.forEach((acc, index) => {
    const id = newId();
    insertAccount.run(id, ledgerId, acc.name, acc.type, acc.icon, acc.color, index, ts, ts);
    accountsByName[acc.name] = id;
  });

  const insertCategory = db.prepare(
    `INSERT INTO categories (
      id, ledger_id, name, type, icon, color, parent_id, sort_order, is_system, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 1, ?, ?)`
  );

  DEFAULT_EXPENSE_CATEGORIES.forEach((cat, index) => {
    const id = newId();
    insertCategory.run(id, ledgerId, cat.name, cat.type, cat.icon, cat.color, index, ts, ts);
    expenseCategoriesByName[cat.name] = id;
  });

  DEFAULT_INCOME_CATEGORIES.forEach((cat, index) => {
    const id = newId();
    insertCategory.run(id, ledgerId, cat.name, cat.type, cat.icon, cat.color, index, ts, ts);
    incomeCategoriesByName[cat.name] = id;
  });

  return {
    accountsByName,
    expenseCategoriesByName,
    incomeCategoriesByName,
  };
}
