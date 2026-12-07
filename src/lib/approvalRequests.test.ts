import { describe, expect, it } from 'vitest';
import { attachmentType, maskEmail, newOtp, normPhone, otpHash, otpMatches, requestState } from './approvalRequests';

const later = new Date(Date.now() + 86_400_000);
const earlier = new Date(Date.now() - 86_400_000);

describe('requestState', () => {
  it('an answer wins over expiry and revoking', () => {
    expect(requestState({ decision: 'REJECTED', revokedAt: new Date(), expiresAt: earlier })).toBe('REJECTED');
  });
  it('open, revoked, expired', () => {
    expect(requestState({ decision: null, revokedAt: null, expiresAt: later })).toBe('OPEN');
    expect(requestState({ decision: null, revokedAt: new Date(), expiresAt: later })).toBe('REVOKED');
    expect(requestState({ decision: null, revokedAt: null, expiresAt: earlier })).toBe('EXPIRED');
  });
});

describe('email codes', () => {
  it('six digits, no leading zero', () => {
    for (let i = 0; i < 50; i++) expect(newOtp()).toMatch(/^[1-9]\d{5}$/);
  });
  it('matches only for the same request, email and code', () => {
    const h = otpHash('req1', 'Priya@Boat.com', '123456');
    expect(otpMatches(h, 'req1', 'priya@boat.com', '123456')).toBe(true);
    expect(otpMatches(h, 'req1', 'priya@boat.com', '123457')).toBe(false);
    expect(otpMatches(h, 'req2', 'priya@boat.com', '123456')).toBe(false);
    expect(otpMatches(h, 'req1', 'other@boat.com', '123456')).toBe(false);
    expect(otpMatches(null, 'req1', 'priya@boat.com', '123456')).toBe(false);
    expect(otpMatches(h, 'req1', 'priya@boat.com', '12 3456')).toBe(false);
  });
});

describe('normPhone', () => {
  it('reads Indian and international numbers', () => {
    expect(normPhone('98470 12345')).toBe('+919847012345');
    expect(normPhone('09847012345')).toBe('+919847012345');
    expect(normPhone('+971 50 123 4567')).toBe('+971501234567');
    expect(normPhone('0097150 1234567')).toBe('+971501234567');
    expect(normPhone('12345')).toBeNull();
    expect(normPhone('')).toBeNull();
  });
});

describe('attachments', () => {
  const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
  const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0]);
  const csv = new TextEncoder().encode('Month,Budget\nDec,50000\n');
  it('trusts the bytes and the name together', () => {
    expect(attachmentType('Plan.PDF', pdf)).toBe('application/pdf');
    expect(attachmentType('workings.xlsx', zip)).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(attachmentType('budget.csv', csv)).toBe('text/csv');
  });
  it('refuses a mismatch or an unknown type', () => {
    expect(attachmentType('workings.xlsx', pdf)).toBeNull();
    expect(attachmentType('run.exe', zip)).toBeNull();
    expect(attachmentType('fake.csv', new Uint8Array([0x4d, 0x5a, 0, 0]))).toBeNull();
  });
});

it('masks an email', () => {
  expect(maskEmail('priya@boat.com')).toBe('pr***@boat.com');
});
