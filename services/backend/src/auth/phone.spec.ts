import { maskPhone, normalizePhone } from './phone';

describe('normalizePhone', () => {
  it.each([
    ['9848022338', '+919848022338'],
    ['098480 22338', '+919848022338'],
    ['+91-98480-22338', '+919848022338'],
    ['+1 650 253 0000', '+16502530000'],
  ])('%s -> %s', (input, expected) => expect(normalizePhone(input)).toBe(expected));

  it.each(['12345', '', 'abcdefghij', '+91 1234567890'])('rejects %p', (input) => {
    expect(() => normalizePhone(input)).toThrow('Enter a valid mobile number');
  });
});

describe('maskPhone', () => {
  it('keeps country code and last four digits', () => {
    expect(maskPhone('+919848022338')).toBe('+91******2338');
  });
});
