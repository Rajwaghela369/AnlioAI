import type { ColumnFlag } from './supabase-types';

// First guess only; the owner reviews every flag on the Connect Supabase screen.
const SENSITIVE =
  /passport|national_id|id_number|ssn|social_security|tax_id|password|secret|token|iban|card_number|cvv|health|medical|diagnos|religio|ethnic|biometric/i;
const PERSONAL =
  /email|phone|mobile|birth|dob|address|street|postcode|postal|zip|first_name|last_name|full_name|contact_name|nationality|gender/i;

export function guessColumnFlag(columnName: string): ColumnFlag {
  if (SENSITIVE.test(columnName)) return 'sensitive';
  if (PERSONAL.test(columnName)) return 'personal';
  return 'normal';
}
