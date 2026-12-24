import { parsePhoneNumberFromString } from 'libphonenumber-js/max';
import { AppException, ErrorCode } from '../common/app-exception';

/**
 * Normalises a phone number to E.164. Numbers without a country code are treated as Indian (+91).
 * Only mobile-capable numbers are accepted since they must receive SMS.
 */
export function normalizePhone(input: string): string {
  const parsed = parsePhoneNumberFromString((input ?? '').trim(), 'IN');
  const type = parsed?.getType();
  const mobileCapable = type === undefined || type === 'MOBILE' || type === 'FIXED_LINE_OR_MOBILE';
  if (!parsed || !parsed.isValid() || !mobileCapable) {
    throw AppException.badRequest(ErrorCode.INVALID_PHONE, 'Enter a valid mobile number');
  }
  return parsed.number;
}

/** "+919876543210" -> "+91******3210" for admin views and logs. */
export function maskPhone(e164: string): string {
  if (e164.length <= 7) return e164;
  return `${e164.slice(0, 3)}${'*'.repeat(e164.length - 7)}${e164.slice(-4)}`;
}
