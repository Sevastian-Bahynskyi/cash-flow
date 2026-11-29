import type { TransactionRow, TransactionInsert } from '@/core/domain/transaction-types'
import type { CategoryRow, CategoryOverrideRow } from '@/core/domain/categories-types'
import type { SavingsAccountRow, SavingsEventRow } from '@/core/domain/savings-types'
import type { LoanRow, LoanEventRow } from '@/core/domain/loans-types'
import type { ReceivableRow, ReceivableEventRow } from '@/core/domain/receivables-types'
import type { TripRow, PlaceRow } from '@/core/domain/trips'
import type { BudgetRow, MerchantRuleRow, TransferPersonRow, ProfileRow, BankConnectionRow, BankAccountRow, SyncRunRow, SplitRow, MerchantLogoRow, PaymentCardRow } from '@/core/domain/rows'

export type { TransactionRow, TransactionInsert, CategoryRow, CategoryOverrideRow, SavingsAccountRow, SavingsEventRow, LoanRow, LoanEventRow, ReceivableRow, ReceivableEventRow, BudgetRow, MerchantRuleRow, TransferPersonRow, ProfileRow, BankConnectionRow, BankAccountRow, SyncRunRow, SplitRow, MerchantLogoRow, PaymentCardRow, TripRow, PlaceRow }

/** Everything the screens read, loaded once per session. */
export type Tables = {
  transactions: TransactionRow[]
  categories: CategoryRow[]
  category_overrides: CategoryOverrideRow[]
  budgets: BudgetRow[]
  /** Category limits for the joint account; same shape as the personal ones in `budgets`. */
  shared_budgets: BudgetRow[]
  savings_accounts: SavingsAccountRow[]
  savings_events: SavingsEventRow[]
  loans: LoanRow[]
  loan_events: LoanEventRow[]
  receivables: ReceivableRow[]
  receivable_events: ReceivableEventRow[]
  merchant_category_rules: MerchantRuleRow[]
  transfer_people: TransferPersonRow[]
  profile: ProfileRow | null
  bank_connections: BankConnectionRow[]
  bank_accounts: BankAccountRow[]
  sync_runs: SyncRunRow[]
  transaction_splits: SplitRow[]
  /** Only merchants that have a logo; filled by scripts/logos.ts. */
  merchant_logos: MerchantLogoRow[]
  trips: TripRow[]
  /** Where merchants are; filled by the sync function. */
  merchant_places: PlaceRow[]
  /** Cards seen on bank rows; the owner says whose each is. */
  payment_cards: PaymentCardRow[]
}
export type TableName = keyof Tables
