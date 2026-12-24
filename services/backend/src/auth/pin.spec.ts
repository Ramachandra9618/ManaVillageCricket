import { hashPin, verifyPin, weakPinReason } from './pin';

describe('PIN rules and hashing', () => {
  it('refuses PINs that are not 4 digits, one digit repeated, or a straight run', () => {
    for (const pin of ['123', '12345', '12a4', '', '0000', '7777', '1234', '6789', '4321', '0123', '9876']) expect(weakPinReason(pin)).not.toBeNull();
    for (const pin of ['2580', '1357', '1123', '9081', '1243']) expect(weakPinReason(pin)).toBeNull();
  });

  it('stores a salted hash that only the right PIN and pepper match', async () => {
    const a = await hashPin('2580', 'pepper-1');
    const b = await hashPin('2580', 'pepper-1');
    expect(a).not.toBe(b); // salted
    expect(a).not.toContain('2580');
    expect(await verifyPin('2580', a, 'pepper-1')).toBe(true);
    expect(await verifyPin('2581', a, 'pepper-1')).toBe(false);
    expect(await verifyPin('2580', a, 'pepper-2')).toBe(false);
    expect(await verifyPin('2580', null, 'pepper-1')).toBe(false);
    expect(await verifyPin('2580', 'garbage', 'pepper-1')).toBe(false);
  });
});
