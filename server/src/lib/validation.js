import { z } from 'zod';
import { EXPENSE_CATEGORIES, INCOME_CATEGORY } from './constants.js';
import { isValidDate, isValidMonth } from './dates.js';

const twoDecimals = (n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

const money = (label, { min = 0, max = 1_000_000_000 } = {}) =>
  z
    .number({ required_error: `${label} is required`, invalid_type_error: `${label} must be a number` })
    .min(min, `${label} must be at least ${min}`)
    .max(max, `${label} is too large`)
    .refine(twoDecimals, `${label}: use at most 2 decimal places`);

export const amountSchema = z
  .number({ required_error: 'Amount is required', invalid_type_error: 'Amount must be a number' })
  .positive('Amount must be greater than 0')
  .max(1_000_000_000, 'Amount is too large')
  .refine(twoDecimals, 'Use at most 2 decimal places');

export const dateSchema = z
  .string({ required_error: 'Date is required' })
  .refine(isValidDate, 'Invalid date (use YYYY-MM-DD)')
  .refine((s) => s >= '2000-01-01' && s <= '2100-12-31', 'Date is out of range');

export const noteSchema = z
  .string()
  .max(200, 'Note is too long (max 200 characters)')
  .transform((s) => s.replace(/[\u0000-\u001F\u007F]+/g, ' ').trim());

export const paymentMethodSchema = z.enum(['cash', 'upi']).default('upi');

export const transactionSchema = z
  .object({
    type: z.enum(['expense', 'income']).default('expense'),
    amount: amountSchema,
    category: z.string().trim().max(40).optional(),
    paymentMethod: paymentMethodSchema,
    date: dateSchema,
    note: noteSchema.default(''),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.type === 'expense' && !EXPENSE_CATEGORIES.includes(v.category)) {
      ctx.addIssue({ code: 'custom', path: ['category'], message: 'Choose a valid category' });
    }
  })
  .transform((v) => ({ ...v, category: v.type === 'income' ? INCOME_CATEGORY : v.category }));

export const idParamSchema = z.coerce.number().int().positive();

export const listQuerySchema = z.object({
  month: z.string().refine(isValidMonth, 'Invalid month').optional(),
  type: z.enum(['expense', 'income']).optional(),
  category: z.string().max(40).optional(),
  paymentMethod: z.enum(['cash', 'upi']).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});

export const summaryQuerySchema = z.object({
  month: z.string().refine(isValidMonth, 'Invalid month').optional(),
});

export const settingsSchema = z
  .object({
    monthlyIncome: money('Monthly income'),
    monthlyIncomeDay: z.coerce.number().int().min(1).max(31).default(1),
    dailyAllowance: money('Daily allowance').default(0),
    monthlySavingsGoal: money('Savings goal'),
    startingSavings: money('Starting savings', { min: -1_000_000_000 }),
    currency: z
      .string({ required_error: 'Currency is required' })
      .trim()
      .min(1, 'Currency is required')
      .max(4, 'Currency symbol is too long')
      .refine((s) => !/[\u0000-\u001F\u007F<>&"']/.test(s), 'Invalid currency symbol'),
    theme: z.enum(['light', 'dark']).optional(),
  })
  .strict();

export const themeSchema = z.object({ theme: z.enum(['light', 'dark']) }).strict();

const email = z
  .string({ required_error: 'Email is required' })
  .trim()
  .toLowerCase()
  .max(254, 'Email is too long')
  .email('Enter a valid email address');

const newPassword = z
  .string({ required_error: 'Password is required' })
  .min(10, 'Password must be at least 10 characters')
  .refine((p) => Buffer.byteLength(p, 'utf8') <= 72, 'Password is too long (max 72 bytes)')
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), 'Password must contain letters and numbers');

export const signupSchema = z.object({ email, password: newPassword }).strict();

export const loginSchema = z
  .object({
    email,
    password: z.string({ required_error: 'Password is required' }).min(1, 'Password is required').max(200),
  })
  .strict();

export const importBodySchema = z
  .object({ csv: z.string().min(1, 'The file is empty').max(2_000_000, 'File is too large (max 2 MB)') })
  .strict();

export const debtSchema = z
  .object({
    type: z.enum(['lend', 'borrow']),
    person: z
      .string({ required_error: 'Person name is required' })
      .trim()
      .min(1, 'Enter a person name')
      .max(80, 'Name is too long'),
    amount: amountSchema,
    paymentMethod: paymentMethodSchema,
    date: dateSchema,
    note: noteSchema.default(''),
  })
  .strict();

export const debtPaymentSchema = z
  .object({
    amount: amountSchema,
    paymentMethod: paymentMethodSchema,
    date: dateSchema,
    note: noteSchema.default(''),
  })
  .strict();

export const recoveryPinSchema = z
  .string({ required_error: 'Recovery PIN is required' })
  .trim()
  .regex(/^\d{6}$/, 'Recovery PIN must be exactly 6 digits');

export const signupWithPinSchema = z
  .object({
    email,
    password: newPassword,
    recoveryPin: recoveryPinSchema,
  })
  .strict();

export const resetPasswordSchema = z
  .object({
    email,
    recoveryPin: recoveryPinSchema,
    newPassword,
  })
  .strict();

export const updatePinSchema = z
  .object({
    recoveryPin: recoveryPinSchema,
  })
  .strict();

export const changePasswordSchema = z
  .object({
    currentPassword: z.string({ required_error: 'Current password is required' }).min(1, 'Current password is required').max(200),
    newPassword,
  })
  .strict();

export const deleteAccountSchema = z
  .object({
    password: z.string({ required_error: 'Password is required' }).min(1, 'Password is required').max(200),
  })
  .strict();
