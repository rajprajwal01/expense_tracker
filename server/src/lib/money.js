// Money is stored as integer minor units (e.g. paise/cents).
export const toMinor = (n) => Math.round(n * 100);
export const fromMinor = (m) => Math.round(m) / 100;
