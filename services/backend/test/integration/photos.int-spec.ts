import { API, createTestContext, login, RAMPUR_TG, resetData, TestContext, TestUser } from './harness';

/** A tiny valid JPEG with an EXIF (location) segment that must not be stored. */
const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8]),
  Buffer.from([0xff, 0xe1, 0x00, 0x0a]),
  Buffer.from('Exif\0\0GP'),
  Buffer.from([0xff, 0xdb, 0x00, 0x04, 0x01, 0x02]),
  Buffer.from([0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9]),
]);

describe('Profile photos (integration)', () => {
  let ctx: TestContext;
  let ravi: TestUser;

  beforeAll(async () => {
    ctx = await createTestContext();
    await resetData(ctx.ds);
    ravi = await login(ctx, { name: 'Ravi Kumar' });
  });
  afterAll(() => ctx.close());

  it('is optional: a new account has no photo', async () => {
    const me = await ctx.http.get(`${API}/auth/me`).set(ravi.auth).expect(200);
    expect(me.body.user.profileImageUrl).toBeNull();
  });

  it('sets a photo without its location data, serves it publicly, and shows it on the linked player profile', async () => {
    const villageId = (await ctx.http.post(`${API}/villages`).set(ravi.auth).send(RAMPUR_TG).expect(201)).body.village.id;
    const player = (await ctx.http.post(`${API}/villages/${villageId}/players`).set(ravi.auth).send({ self: true }).expect(201)).body;
    expect(player.photoUrl).toBeNull();

    const res = await ctx.http.put(`${API}/users/me/photo`).set(ravi.auth).send({ image: `data:image/jpeg;base64,${JPEG.toString('base64')}` }).expect(200);
    const url: string = res.body.profileImageUrl;
    expect(url).toMatch(new RegExp(`^users/${ravi.id}/photo\\?v=\\d+$`));

    const img = await ctx.http.get(`${API}/${url}`).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(img.headers['content-type']).toBe('image/jpeg');
    expect(img.headers['cache-control']).toContain('immutable');
    expect((img.body as Buffer).includes(Buffer.from('Exif'))).toBe(false);
    expect((img.body as Buffer)[0]).toBe(0xff);

    expect((await ctx.http.get(`${API}/players/${player.id}`).expect(200)).body.photoUrl).toBe(url);
    expect((await ctx.http.get(`${API}/auth/me`).set(ravi.auth).expect(200)).body.user.profileImageUrl).toBe(url);
  });

  it('refuses files that are not photos, and oversized ones', async () => {
    const svg = await ctx.http.put(`${API}/users/me/photo`).set(ravi.auth).send({ image: Buffer.from('<svg onload="alert(1)"/>').toString('base64') }).expect(400);
    expect(svg.body.message).toBe('Use a JPEG, PNG or WebP photo');
    const big = await ctx.http.put(`${API}/users/me/photo`).set(ravi.auth).send({ image: Buffer.alloc(155_000, 7).toString('base64') }).expect(400);
    expect(big.body.message).toBe('The photo is too large; choose a smaller one');
    const huge = await ctx.http.put(`${API}/users/me/photo`).set(ravi.auth).send({ image: 'A'.repeat(300_000) }).expect(413);
    expect(huge.body.message).toContain('too large');
    await ctx.http.put(`${API}/users/me/photo`).send({ image: JPEG.toString('base64') }).expect(401);
  });

  it('removes the photo from the account and the linked player profile', async () => {
    const me = await ctx.http.delete(`${API}/users/me/photo`).set(ravi.auth).expect(200);
    expect(me.body.profileImageUrl).toBeNull();
    await ctx.http.get(`${API}/users/${ravi.id}/photo`).expect(404);
    const mine = (await ctx.http.get(`${API}/users/me/players`).set(ravi.auth).expect(200)).body;
    expect(mine[0].photoUrl).toBeNull();
  });
});
