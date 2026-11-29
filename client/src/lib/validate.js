const AMOUNT_RE = /^\d+(\.\d{1,2})?$/;

function isValidDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function validateTransaction({ type, amount, category, date, note }, categories) {
  const errors = {};
  const a = String(amount).trim();
  if (!a) errors.amount = 'Enter an amount';
  else if (!AMOUNT_RE.test(a)) errors.amount = 'Use a positive number with at most 2 decimals';
  else if (Number(a) <= 0) errors.amount = 'Amount must be greater than 0';
  else if (Number(a) > 1_000_000_000) errors.amount = 'Amount is too large';

  if (!isValidDate(date)) errors.date = 'Pick a valid date';
  else if (date < '2000-01-01' || date > '2100-12-31') errors.date = 'Date is out of range';

  if (type === 'expense' && !categories.includes(category)) errors.category = 'Choose a category';
  if (note.length > 200) errors.note = 'Note is too long (max 200 characters)';
  return errors;
}

function validateNewPassword(password) {
  if (!password) return 'Enter a password';
  if (password.length < 10) return 'Use at least 10 characters';
  if (new TextEncoder().encode(password).length > 72) return 'Password is too long (max 72 bytes)';
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'Include both letters and numbers';
  return '';
}

export function validateAuth({ mode, email, password, recoveryPin }) {
  const errors = {};
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || email.length > 254) {
    errors.email = 'Enter a valid email address';
  }

  if (mode === 'login') {
    if (!password) errors.password = 'Enter your password';
  } else if (mode === 'signup') {
    const pwErr = validateNewPassword(password);
    if (pwErr) errors.password = pwErr;
    if (!/^\d{6}$/.test((recoveryPin || '').trim())) {
      errors.recoveryPin = 'Enter a 6-digit PIN (numbers only)';
    }
  } else if (mode === 'reset') {
    if (!/^\d{6}$/.test((recoveryPin || '').trim())) {
      errors.recoveryPin = 'Enter your 6-digit recovery PIN';
    }
    const pwErr = validateNewPassword(password);
    if (pwErr) errors.password = pwErr;
  }

  return errors;
}

export function validateSettings({ monthlyIncome, dailyAllowance, monthlySavingsGoal, startingSavings, currency }) {
  const errors = {};
  const nonNegative = (v) => /^\d+(\.\d{1,2})?$/.test(String(v).trim()) && Number(v) <= 1_000_000_000;
  if (!nonNegative(monthlyIncome)) errors.monthlyIncome = 'Enter 0 or a positive amount (max 2 decimals)';
  if (!nonNegative(dailyAllowance)) errors.dailyAllowance = 'Enter 0 or a positive amount (max 2 decimals)';
  if (!nonNegative(monthlySavingsGoal)) errors.monthlySavingsGoal = 'Enter 0 or a positive amount (max 2 decimals)';
  if (!/^-?\d+(\.\d{1,2})?$/.test(String(startingSavings).trim()) || Math.abs(Number(startingSavings)) > 1_000_000_000) {
    errors.startingSavings = 'Enter a number (max 2 decimals)';
  }
  const c = currency.trim();
  if (c.length < 1 || c.length > 4) errors.currency = 'Use 1-4 characters, e.g. ₹ or $';
  else if (/[<>&"'\u0000-\u001F]/.test(c)) errors.currency = 'Invalid character';
  return errors;
}
