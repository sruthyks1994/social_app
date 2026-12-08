/**
 * End-to-end tests against the real app on an in-memory PostgreSQL + PostGIS (PGlite).
 * They cover the behaviours the architecture plan calls launch blockers: auth/session safety,
 * privacy of personal data, location fuzzing, blocks, capacity under concurrency and messaging.
 */
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'pglite://memory';
process.env.DEV_FIXED_OTP = '123456';
process.env.OTP_IP_LIMIT_PER_HOUR = '10000'; // every test signs up from 127.0.0.1

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';

const { AppModule } = await import('../src/app.module.js');
const { configureApp } = await import('../src/bootstrap.js');
const { OutboxRelay } = await import('../src/platform/outbox/outbox.js');
const { GRID_M, snapToGrid } = await import('../src/platform/geo.js');

let app: INestApplication<App>;
let phoneSeq = 0;

type Session = {
  token: string;
  refreshToken: string;
  id: string;
  name: string;
};

const api = () => request(app.getHttpServer());
const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });
const drain = () => app.get(OutboxRelay).drain();

async function signUp(
  name: string,
  opts: {
    verified?: boolean;
    lat?: number;
    lng?: number;
    onMap?: boolean;
  } = {},
): Promise<Session> {
  const phone = `98${String(10_000_000 + ++phoneSeq)}`;
  await api().post('/v1/auth/otp/request').send({ phone }).expect(200);
  const res = await api()
    .post('/v1/auth/otp/verify')
    .send({ phone, code: '123456' })
    .expect(200);
  const s: Session = {
    token: res.body.accessToken,
    refreshToken: res.body.refreshToken,
    id: res.body.user.id,
    name,
  };
  await api()
    .patch('/v1/me')
    .set(auth(s))
    .send({
      name,
      birthYear: 1996,
      interests: ['Trekking', 'Chess', 'Startups'],
    })
    .expect(200);
  if (opts.verified)
    await api()
      .post('/v1/me/verifications')
      .set(auth(s))
      .send({ type: 'photo' })
      .expect(201);
  if (opts.lat != null)
    await api()
      .put('/v1/me/location')
      .set(auth(s))
      .send({ lat: opts.lat, lng: opts.lng })
      .expect(200);
  if (opts.onMap)
    await api()
      .patch('/v1/me/privacy')
      .set(auth(s))
      .send({ showOnMap: true })
      .expect(200);
  return s;
}

const inHours = (h: number) =>
  new Date(Date.now() + h * 3600_000).toISOString();

async function createPlan(
  host: Session,
  overrides: Record<string, unknown> = {},
) {
  const res = await api()
    .post('/v1/activities')
    .set(auth(host))
    .send({
      title: 'Morning badminton',
      description: 'Doubles at the club',
      categoryId: 'sports',
      format: 'group',
      startsAt: inHours(20),
      durationMins: 90,
      area: 'HSR Layout',
      venue: 'Smash Arena, Sector 2',
      capacity: 4,
      joinPolicy: 'open',
      visibility: 'public',
      ...overrides,
    })
    .expect(201);
  return res.body as { id: string; conversationId: string; venue?: string };
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = moduleRef.createNestApplication();
  await configureApp(app);
  await app.init();
}, 60_000);

afterAll(async () => {
  await app?.close();
});

describe('auth', () => {
  it('signs up with a phone code and returns no private data', async () => {
    const phone = '9876500001';
    const req = await api()
      .post('/v1/auth/otp/request')
      .send({ phone })
      .expect(200);
    expect(req.body.devCode).toBe('123456');
    const res = await api()
      .post('/v1/auth/otp/verify')
      .send({ phone, code: '123456' })
      .expect(200);
    expect(res.body.isNew).toBe(true);
    expect(res.body.accessToken).toBeTruthy();
    expect(JSON.stringify(res.body)).not.toContain('98765');
    expect(res.body.user.badges.phone).toBe(true);
  });

  it('rejects a wrong code and a reused code', async () => {
    const phone = '9876500002';
    await api().post('/v1/auth/otp/request').send({ phone }).expect(200);
    await api()
      .post('/v1/auth/otp/verify')
      .send({ phone, code: '000000' })
      .expect(400);
    await api()
      .post('/v1/auth/otp/verify')
      .send({ phone, code: '123456' })
      .expect(200);
    await api()
      .post('/v1/auth/otp/verify')
      .send({ phone, code: '123456' })
      .expect(400);
  });

  it('requires a token on protected routes', async () => {
    await api().get('/v1/me').expect(401);
    await api()
      .get('/v1/me')
      .set('Authorization', 'Bearer nonsense')
      .expect(401);
  });

  it('rotates refresh tokens and revokes the family when an old one is reused', async () => {
    const s = await signUp('Rotator');
    const first = await api()
      .post('/v1/auth/refresh')
      .send({ refreshToken: s.refreshToken })
      .expect(200);
    expect(first.body.refreshToken).not.toBe(s.refreshToken);
    // Replaying the original token looks like theft → everything in the family is revoked.
    await api()
      .post('/v1/auth/refresh')
      .send({ refreshToken: s.refreshToken })
      .expect(401);
    await api()
      .post('/v1/auth/refresh')
      .send({ refreshToken: first.body.refreshToken })
      .expect(401);
  });

  it('enforces 18+', async () => {
    const s = await signUp('Grownup');
    const res = await api()
      .patch('/v1/me')
      .set(auth(s))
      .send({ birthYear: new Date().getFullYear() - 16 })
      .expect(400);
    expect(res.body.error).toBe('validation_failed');
  });
});

describe('privacy and safety', () => {
  it('never exposes phone or birth year on public profiles', async () => {
    const a = await signUp('Ananya');
    const b = await signUp('Rahul');
    const res = await api().get(`/v1/users/${a.id}`).set(auth(b)).expect(200);
    expect(res.body.name).toBe('Ananya');
    expect(res.body.age).toBeGreaterThan(17);
    for (const key of ['phone', 'birthYear', 'phoneNumber', 'location', 'geo'])
      expect(res.body).not.toHaveProperty(key);
    await api()
      .patch('/v1/me/privacy')
      .set(auth(a))
      .send({ showAge: false })
      .expect(200);
    const hidden = await api()
      .get(`/v1/users/${a.id}`)
      .set(auth(b))
      .expect(200);
    expect(hidden.body.age).toBeUndefined();
  });

  it('snaps stored locations to the ~500 m grid', async () => {
    const a = await signUp('Kabir');
    const raw = { lat: 12.913371, lng: 77.648812 };
    const res = await api()
      .put('/v1/me/location')
      .set(auth(a))
      .send(raw)
      .expect(200);
    expect(res.body).toMatchObject({
      ...snapToGrid(raw),
      precisionM: GRID_M,
      area: 'HSR Layout',
    });
    expect(res.body.lat).not.toBe(raw.lat);
  });

  it('shows people on the map only after they opt in, and hides blocked people', async () => {
    const viewer = await signUp('Viewer', { lat: 12.9121, lng: 77.6446 });
    const shy = await signUp('Shy', { lat: 12.913, lng: 77.646 });
    const open = await signUp('Open', { lat: 12.92, lng: 77.64, onMap: true });
    await api()
      .put('/v1/me/vibe')
      .set(auth(open))
      .send({ emoji: '☕', text: 'Up for chai', hours: 2 })
      .expect(200);

    const map = await api().get('/v1/map').set(auth(viewer)).expect(200);
    const ids = map.body.people.map((p: { user: { id: string } }) => p.user.id);
    expect(ids).toContain(open.id);
    expect(ids).not.toContain(shy.id);
    const pin = map.body.people.find(
      (p: { user: { id: string } }) => p.user.id === open.id,
    );
    expect(pin.vibe.text).toBe('Up for chai');
    expect(pin.distance).toMatch(/km/);
    expect(pin.geo).toEqual(snapToGrid({ lat: 12.92, lng: 77.64 }));

    await api().post(`/v1/blocks/${open.id}`).set(auth(viewer)).expect(204);
    const after = await api().get('/v1/map').set(auth(viewer)).expect(200);
    expect(
      after.body.people.map((p: { user: { id: string } }) => p.user.id),
    ).not.toContain(open.id);
    await api().get(`/v1/users/${open.id}`).set(auth(viewer)).expect(404);
    // Blocking works both ways.
    await api().get(`/v1/users/${viewer.id}`).set(auth(open)).expect(404);
  });

  it('accepts confidential reports', async () => {
    const a = await signUp('Reporter');
    const b = await signUp('Reported');
    await api()
      .post('/v1/reports')
      .set(auth(a))
      .send({ subjectType: 'user', subjectId: b.id, reason: 'spam' })
      .expect(201);
  });

  it('dedupes community interests and returns match % on people', async () => {
    const a = await signUp('Matcher A', {
      lat: 12.9121,
      lng: 77.6446,
      onMap: true,
    });
    const b = await signUp('Matcher B', {
      lat: 12.913,
      lng: 77.645,
      onMap: true,
    });

    const created = await api()
      .post('/v1/interests')
      .set(auth(a))
      .send({ name: 'Biriyani' })
      .expect(201);
    const again = await api()
      .post('/v1/interests')
      .set(auth(b))
      .send({ name: 'Biriyani!!' })
      .expect(201);
    expect(again.body.id).toBe(created.body.id);

    const suggest = await api()
      .get('/v1/interests?q=Biryani')
      .set(auth(a))
      .expect(200);
    expect(
      suggest.body.suggestions.some(
        (s: { id: string }) => s.id === created.body.id,
      ) ||
        suggest.body.matches.some(
          (s: { id: string }) => s.id === created.body.id,
        ),
    ).toBe(true);

    await api()
      .patch('/v1/me')
      .set(auth(a))
      .send({ interestIds: [created.body.id] })
      .expect(200);
    await api()
      .patch('/v1/me')
      .set(auth(b))
      .send({ interestIds: [created.body.id] })
      .expect(200);

    const people = await api()
      .get('/v1/people?radiusKm=12')
      .set(auth(a))
      .expect(200);
    const hit = people.body.people.find(
      (p: { user: { id: string } }) => p.user.id === b.id,
    );
    expect(hit).toBeTruthy();
    expect(hit.matchPct).toBeGreaterThan(0);
    expect(hit.sharedInterests).toContain('Biriyani');
  });
});

describe('plans', () => {
  it('hides the exact venue until you are in', async () => {
    const host = await signUp('Host');
    const guest = await signUp('Guest');
    const plan = await createPlan(host);
    expect(plan.venue).toBe('Smash Arena, Sector 2');
    const before = await api()
      .get(`/v1/activities/${plan.id}`)
      .set(auth(guest))
      .expect(200);
    expect(before.body.venue).toBeUndefined();
    expect(before.body.conversationId).toBeUndefined();
    const joined = await api()
      .post(`/v1/activities/${plan.id}/participation`)
      .set(auth(guest))
      .expect(200);
    expect(joined.body.myStatus).toBe('approved');
    expect(joined.body.venue).toBe('Smash Arena, Sector 2');
    expect(joined.body.participants.map((p: { id: string }) => p.id)).toEqual([
      host.id,
      guest.id,
    ]);
  });

  it('never overbooks when people join at the same moment', async () => {
    const host = await signUp('Busy host');
    const plan = await createPlan(host, { capacity: 3 });
    const guests = await Promise.all(
      Array.from({ length: 5 }, (_, i) => signUp(`Racer ${i}`)),
    );
    const results = await Promise.all(
      guests.map((g) =>
        api().post(`/v1/activities/${plan.id}/participation`).set(auth(g)),
      ),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(2);
    expect(results.filter((r) => r.status === 409)).toHaveLength(3);
    const final = await api()
      .get(`/v1/activities/${plan.id}`)
      .set(auth(host))
      .expect(200);
    expect(final.body.participantCount).toBe(3);
  });

  it('runs the request → approve flow with notifications', async () => {
    const host = await signUp('Approver');
    const guest = await signUp('Requester');
    const plan = await createPlan(host, { joinPolicy: 'approval' });
    const req = await api()
      .post(`/v1/activities/${plan.id}/participation`)
      .set(auth(guest))
      .expect(200);
    expect(req.body.myStatus).toBe('requested');
    await drain();
    const hostInbox = await api()
      .get('/v1/notifications')
      .set(auth(host))
      .expect(200);
    expect(hostInbox.body[0]).toMatchObject({
      kind: 'join_request',
      userId: guest.id,
      activityId: plan.id,
    });

    const pending = await api()
      .get(`/v1/activities/${plan.id}/requests`)
      .set(auth(host))
      .expect(200);
    expect(
      pending.body.map((r: { user: { id: string } }) => r.user.id),
    ).toEqual([guest.id]);
    await api()
      .get(`/v1/activities/${plan.id}/requests`)
      .set(auth(guest))
      .expect(403);

    await api()
      .post(`/v1/activities/${plan.id}/requests/${guest.id}/approve`)
      .set(auth(host))
      .expect(200);
    await drain();
    const guestInbox = await api()
      .get('/v1/notifications')
      .set(auth(guest))
      .expect(200);
    expect(guestInbox.body[0].kind).toBe('approved');
    const resolved = await api()
      .get('/v1/notifications')
      .set(auth(host))
      .expect(200);
    expect(
      resolved.body.find((n: { kind: string }) => n.kind === 'join_request')
        .resolved,
    ).toBe('approved');
  });

  it('keeps verified-only plans for verified people', async () => {
    const host = await signUp('Strict host', { verified: true });
    const plan = await createPlan(host, { visibility: 'verified_only' });
    const unverified = await signUp('Unverified');
    const verified = await signUp('Verified', { verified: true });
    await api()
      .post(`/v1/activities/${plan.id}/participation`)
      .set(auth(unverified))
      .expect(403);
    await api()
      .post(`/v1/activities/${plan.id}/participation`)
      .set(auth(verified))
      .expect(200);
  });

  it('lists nearby plans in the feed and filters by category', async () => {
    const host = await signUp('Feeder', { lat: 12.9116, lng: 77.6474 });
    await createPlan(host, {
      title: 'Board game night',
      categoryId: 'games',
      area: 'Koramangala',
    });
    const viewer = await signUp('Browser', { lat: 12.9121, lng: 77.6446 });
    const games = await api()
      .get('/v1/activities?category=games&radiusKm=10')
      .set(auth(viewer))
      .expect(200);
    expect(
      games.body.some((a: { title: string }) => a.title === 'Board game night'),
    ).toBe(true);
    expect(
      games.body.every((a: { categoryId: string }) => a.categoryId === 'games'),
    ).toBe(true);
  });
});

describe('messaging', () => {
  it('sends idempotently, tracks unread and read receipts', async () => {
    const host = await signUp('Chatty host');
    const guest = await signUp('Chatty guest');
    const plan = await createPlan(host);
    await api()
      .post(`/v1/activities/${plan.id}/participation`)
      .set(auth(guest))
      .expect(200);
    const convId = plan.conversationId;

    const first = await api()
      .post(`/v1/conversations/${convId}/messages`)
      .set(auth(guest))
      .send({ clientMsgId: 'client-msg-0001', body: 'Hi all!' })
      .expect(201);
    const retry = await api()
      .post(`/v1/conversations/${convId}/messages`)
      .set(auth(guest))
      .send({ clientMsgId: 'client-msg-0001', body: 'Hi all!' })
      .expect(201);
    expect(retry.body.id).toBe(first.body.id);

    const list = await api()
      .get('/v1/conversations')
      .set(auth(host))
      .expect(200);
    expect(list.body.find((c: { id: string }) => c.id === convId).unread).toBe(
      1,
    );

    await api()
      .post(`/v1/conversations/${convId}/read`)
      .set(auth(host))
      .expect(204);
    const msgs = await api()
      .get(`/v1/conversations/${convId}/messages`)
      .set(auth(guest))
      .expect(200);
    expect(msgs.body.items).toHaveLength(1);
    expect(msgs.body.items[0].status).toBe('read');
  });

  it('keeps outsiders out of conversations', async () => {
    const host = await signUp('Private host');
    const outsider = await signUp('Outsider');
    const plan = await createPlan(host);
    await api()
      .get(`/v1/conversations/${plan.conversationId}/messages`)
      .set(auth(outsider))
      .expect(403);
    await api()
      .post(`/v1/conversations/${plan.conversationId}/messages`)
      .set(auth(outsider))
      .send({ clientMsgId: 'client-msg-0002', body: 'let me in' })
      .expect(403);
  });

  it('respects who-can-message and blocks for direct messages', async () => {
    const strict = await signUp('Strict'); // default: verified only
    const stranger = await signUp('Stranger');
    await api()
      .post('/v1/conversations/direct')
      .set(auth(stranger))
      .send({ userId: strict.id })
      .expect(403);
    const verified = await signUp('Badge holder', { verified: true });
    const dm = await api()
      .post('/v1/conversations/direct')
      .set(auth(verified))
      .send({ userId: strict.id })
      .expect(200);
    await api().post(`/v1/blocks/${verified.id}`).set(auth(strict)).expect(204);
    await api()
      .post(`/v1/conversations/${dm.body.id}/messages`)
      .set(auth(verified))
      .send({ clientMsgId: 'client-msg-0003', body: 'hello?' })
      .expect(403);
  });
});

describe('realtime', () => {
  it('delivers new messages over Socket.IO and rejects unauthenticated sockets', async () => {
    const { io } = await import('socket.io-client');
    await app.listen(0);
    const port = (
      app.getHttpServer() as unknown as import('node:net').Server
    ).address() as { port: number };
    const url0 = port.port;
    const url = `http://127.0.0.1:${url0}`;

    const host = await signUp('Live host');
    const guest = await signUp('Live guest');
    const plan = await createPlan(host);
    await api()
      .post(`/v1/activities/${plan.id}/participation`)
      .set(auth(guest))
      .expect(200);

    const intruder = io(url, {
      auth: { token: 'bad' },
      transports: ['websocket'],
    });
    await new Promise<void>((resolve) =>
      intruder.on('disconnect', () => resolve()),
    );

    const client = io(url, {
      auth: { token: host.token },
      transports: ['websocket'],
    });
    await new Promise<void>((resolve) => client.on('ready', () => resolve()));
    const received = new Promise<{ body: string; senderId: string }>(
      (resolve) => client.on('message.created', resolve),
    );

    await api()
      .post(`/v1/conversations/${plan.conversationId}/messages`)
      .set(auth(guest))
      .send({ clientMsgId: 'client-msg-live1', body: 'On my way!' })
      .expect(201);
    await drain();
    await expect(received).resolves.toMatchObject({
      body: 'On my way!',
      senderId: guest.id,
    });
    client.close();
    intruder.close();
  });
});
