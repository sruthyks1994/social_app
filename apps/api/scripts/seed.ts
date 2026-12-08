/**
 * Loads the demo city (Bengaluru) into the database: people, plans, chats and notifications that
 * match the mobile app's demo data. Every write goes through the real services, so seeded data
 * obeys the same rules (snapped locations, capacity checks, outbox events) as live traffic.
 *
 *   npm run seed            # local embedded database (.data/pglite)
 *   DATABASE_URL=postgres://… npm run seed
 *
 * Sign in as any demo person with their number and the dev code. Demo numbers are fake.
 */
import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { sql } from 'drizzle-orm';

import { AppModule } from '../src/app.module.js';
import { ActivityService } from '../src/modules/activity/activity.service.js';
import { IdentityService } from '../src/modules/identity/identity.module.js';
import { LocationService } from '../src/modules/location/location.module.js';
import { PlacesService } from '../src/modules/location/places.service.js';
import { MessagingService } from '../src/modules/messaging/messaging.service.js';
import { InterestsService } from '../src/modules/profile/interests.service.js';
import { ProfileService } from '../src/modules/profile/profile.service.js';
import { VerificationService } from '../src/modules/verification/verification.module.js';
import { DB, type Database } from '../src/platform/db/database.js';
import { OutboxRelay } from '../src/platform/outbox/outbox.js';

type Person = {
  key: string;
  phone: string;
  name: string;
  birthYear: number;
  color:
    'lime' | 'pink' | 'cyan' | 'orange' | 'yellow' | 'violet' | 'mint' | 'red';
  bio: string;
  interests: string[];
  verified: ('photo' | 'id')[];
  at: { lat: number; lng: number };
  onMap: boolean;
  whoCanMessage?: 'everyone' | 'verified';
  vibe?: { emoji: string; text: string; hours: number };
  places?: string[];
};

const PEOPLE: Person[] = [
  {
    key: 'demo',
    phone: '+919000000000',
    name: 'Demo',
    birthYear: 1996,
    color: 'lime',
    bio: 'Trying out Gather.',
    interests: ['Trekking', 'Board games', 'Startups', 'Cycling', 'Food', 'Biryani'],
    verified: [],
    at: { lat: 12.9121, lng: 77.6446 },
    onMap: false,
    places: ['Third Wave Coffee HSR', 'Meghana Foods Indiranagar'],
  },
  {
    key: 'ananya',
    phone: '+919000000001',
    name: 'Ananya',
    birthYear: 1999,
    color: 'pink',
    bio: 'Product designer. Weekend trekker, weekday filter-coffee loyalist.',
    interests: ['Trekking', 'Design', 'Filter coffee', 'Food'],
    verified: ['photo', 'id'],
    at: { lat: 12.9338, lng: 77.6268 },
    onMap: true,
    whoCanMessage: 'everyone',
    vibe: { emoji: '☕', text: 'Up for filter coffee', hours: 2 },
    places: ['Third Wave Coffee HSR', 'Truffles Koramangala'],
  },
  {
    key: 'rahul',
    phone: '+919000000002',
    name: 'Rahul',
    birthYear: 1995,
    color: 'cyan',
    bio: 'Badminton every morning. Looking for doubles partners!',
    interests: ['Badminton', 'Running', 'Startups'],
    verified: ['photo'],
    at: { lat: 12.9165, lng: 77.6126 },
    onMap: true,
    whoCanMessage: 'everyone',
    vibe: { emoji: '🏸', text: 'Need a doubles partner', hours: 1 },
  },
  {
    key: 'meera',
    phone: '+919000000003',
    name: 'Meera',
    birthYear: 2001,
    color: 'violet',
    bio: 'Board game hoarder. I will teach you Catan whether you like it or not.',
    interests: ['Board games', 'Chess', 'Movies'],
    verified: [],
    at: { lat: 12.9372, lng: 77.6201 },
    onMap: true,
    vibe: { emoji: '🎲', text: 'Teaching Catan tonight', hours: 3 },
  },
  {
    key: 'arjun',
    phone: '+919000000004',
    name: 'Arjun',
    birthYear: 1997,
    color: 'red',
    bio: 'Backend engineer, amateur guitarist, eternal street-food explorer.',
    interests: ['Live music', 'Street food', 'Startups', 'Food', 'Momos', 'Biryani'],
    verified: ['photo', 'id'],
    at: { lat: 12.9707, lng: 77.6391 },
    onMap: true,
    vibe: { emoji: '🍜', text: 'Momo hunt, anyone?', hours: 1 },
    places: ['Meghana Foods Indiranagar', 'Empire Restaurant Koramangala', 'Burma Burma Indiranagar'],
  },
  {
    key: 'priya',
    phone: '+919000000005',
    name: 'Priya',
    birthYear: 1993,
    color: 'yellow',
    bio: 'Yoga teacher. Sunrise sessions in Cubbon Park.',
    interests: ['Yoga', 'Meditation', 'Cooking', 'Food'],
    verified: ['photo', 'id'],
    at: { lat: 12.9763, lng: 77.5929 },
    onMap: false,
    places: ['CTR Shri Sagar', 'MTR Lalbagh'],
  },
  {
    key: 'kabir',
    phone: '+919000000006',
    name: 'Kabir',
    birthYear: 2000,
    color: 'orange',
    bio: 'Photographer. Golden hour is my love language.',
    interests: ['Photography', 'Travel', 'Cycling'],
    verified: [],
    at: { lat: 12.9741, lng: 77.6078 },
    onMap: true,
    vibe: { emoji: '📸', text: 'Golden hour walk', hours: 2 },
  },
  {
    key: 'sneha',
    phone: '+919000000007',
    name: 'Sneha',
    birthYear: 1998,
    color: 'lime',
    bio: 'Bookworm, slow-reader club founder, chai over coffee.',
    interests: ['Reading', 'Languages', 'Pottery'],
    verified: ['photo'],
    at: { lat: 12.9622, lng: 77.6359 },
    onMap: true,
  },
  {
    key: 'vikram',
    phone: '+919000000008',
    name: 'Vikram',
    birthYear: 1991,
    color: 'mint',
    bio: 'Sunday football, Monday regret.',
    interests: ['Football', 'Running', 'Gaming'],
    verified: ['photo', 'id'],
    at: { lat: 12.9098, lng: 77.6512 },
    onMap: true,
    vibe: { emoji: '⚽', text: 'Short 1 for 7-a-side', hours: 1 },
  },
];

/** A clean local time `day` days from today; rolls a day forward if it would start within the hour. */
function at(day: number, hour: number, min = 0) {
  const d = new Date();
  d.setDate(d.getDate() + day);
  d.setHours(hour, min, 0, 0);
  if (d.getTime() < Date.now() + 3600_000) d.setDate(d.getDate() + 1);
  return d.toISOString();
}

type Plan = {
  key: string;
  host: string;
  title: string;
  description: string;
  categoryId:
    | 'coffee'
    | 'sports'
    | 'outdoors'
    | 'food'
    | 'music'
    | 'games'
    | 'art'
    | 'wellness'
    | 'tech'
    | 'learning'
    | 'kpop'
    | 'bl'
    | 'date';
  format: 'group' | 'one_on_one';
  startsAt: string;
  durationMins: number;
  area: string;
  venue: string;
  capacity: number;
  joinPolicy: 'open' | 'approval';
  visibility: 'public' | 'verified_only';
  emoji?: string;
  going?: string[];
  requested?: string[];
};

const PLANS: Plan[] = [
  {
    key: 'trek',
    host: 'ananya',
    title: 'Sunrise trek to Skandagiri',
    description:
      'Easy-moderate night trek, reaching the summit for sunrise above the clouds. Carpool from Hebbal. Bring a torch, water and a light jacket.',
    categoryId: 'outdoors',
    format: 'group',
    startsAt: at(2, 3, 30),
    durationMins: 360,
    area: 'Hebbal',
    venue: 'Hebbal Flyover bus stop, Gate 2',
    capacity: 12,
    joinPolicy: 'approval',
    visibility: 'verified_only',
    going: ['arjun', 'sneha', 'vikram'],
  },
  {
    key: 'badminton',
    host: 'rahul',
    title: 'Morning badminton doubles',
    description:
      'Intermediate level doubles. Court is booked, shuttles provided. Split court fee ₹150 each.',
    categoryId: 'sports',
    format: 'group',
    startsAt: at(1, 6, 30),
    durationMins: 90,
    area: 'Indiranagar',
    venue: 'Smash Arena, 12th Main',
    capacity: 4,
    joinPolicy: 'open',
    visibility: 'public',
    going: ['vikram'],
  },
  {
    key: 'boardgames',
    host: 'meera',
    title: 'Board game night: Catan & Codenames',
    description:
      'Cozy evening of board games at a café. Beginners very welcome — I will explain every rule twice.',
    categoryId: 'games',
    format: 'group',
    startsAt: at(0, 19),
    durationMins: 180,
    area: 'Koramangala',
    venue: 'Dice & Dine Café, 5th Block',
    capacity: 8,
    joinPolicy: 'open',
    visibility: 'public',
    going: ['sneha', 'arjun', 'demo'],
  },
  {
    key: 'coffee',
    host: 'ananya',
    title: 'Filter coffee & design chat',
    description:
      'One-on-one coffee to talk portfolios, design systems, or anything creative.',
    categoryId: 'coffee',
    format: 'one_on_one',
    startsAt: at(2, 10),
    durationMins: 60,
    area: 'Jayanagar',
    venue: 'Brahmin’s Coffee Bar',
    capacity: 2,
    joinPolicy: 'approval',
    visibility: 'public',
  },
  {
    key: 'yoga',
    host: 'priya',
    title: 'Sunrise yoga in Cubbon Park',
    description:
      'Gentle hatha flow for all levels. Bring a mat and water. We finish with 10 minutes of breathwork.',
    categoryId: 'wellness',
    format: 'group',
    startsAt: at(1, 6),
    durationMins: 75,
    area: 'Cubbon Park',
    venue: 'Bandstand lawn, near the library',
    capacity: 20,
    joinPolicy: 'open',
    visibility: 'public',
    going: ['ananya', 'sneha', 'meera', 'rahul', 'kabir'],
  },
  {
    key: 'foodcrawl',
    host: 'arjun',
    title: 'VV Puram street food crawl',
    description:
      'Six stalls, one evening, zero regrets. Come hungry. Everyone pays for their own food.',
    categoryId: 'food',
    format: 'group',
    startsAt: at(1, 18, 30),
    durationMins: 150,
    area: 'Basavanagudi',
    venue: 'VV Puram Food Street entrance',
    capacity: 6,
    joinPolicy: 'open',
    visibility: 'public',
    going: ['kabir', 'vikram', 'rahul', 'meera', 'sneha'],
  },
  {
    key: 'photowalk',
    host: 'kabir',
    title: 'Golden hour photo walk',
    description:
      'Street photography walk around Church Street. Any camera works, including your phone.',
    categoryId: 'art',
    format: 'group',
    startsAt: at(0, 17),
    durationMins: 120,
    area: 'MG Road',
    venue: 'Church Street, near Blossom Book House',
    capacity: 10,
    joinPolicy: 'open',
    visibility: 'public',
    going: ['ananya'],
  },
  {
    key: 'bookclub',
    host: 'sneha',
    title: 'Slow readers book club',
    description:
      'This month: short stories. Read whatever you like and come share a favorite passage.',
    categoryId: 'learning',
    format: 'group',
    startsAt: at(3, 11),
    durationMins: 120,
    area: 'Malleshwaram',
    venue: 'Third Wave Coffee, 8th Cross',
    capacity: 10,
    joinPolicy: 'approval',
    visibility: 'public',
    going: ['meera'],
    requested: ['demo'],
  },
  {
    key: 'football',
    host: 'vikram',
    title: 'Sunday 7-a-side football',
    description:
      'Friendly game, mixed skill levels. Turf booked. Wear studs or turf shoes.',
    categoryId: 'sports',
    format: 'group',
    startsAt: at(4, 7),
    durationMins: 90,
    area: 'HSR Layout',
    venue: 'Kickoff Turf, Sector 2',
    capacity: 14,
    joinPolicy: 'open',
    visibility: 'public',
    emoji: '⚽',
    going: ['rahul', 'arjun'],
  },
  {
    key: 'openmic',
    host: 'arjun',
    title: 'Open mic & jam session',
    description: 'Bring your instrument or just your voice. Acoustic only.',
    categoryId: 'music',
    format: 'group',
    startsAt: at(2, 19, 30),
    durationMins: 150,
    area: 'Indiranagar',
    venue: 'The Humming Tree, 12th Main',
    capacity: 15,
    joinPolicy: 'open',
    visibility: 'public',
    going: ['meera', 'kabir'],
  },
  {
    key: 'lakejog',
    host: 'priya',
    title: 'Ulsoor Lake evening jog',
    description: 'Easy 5k pace group. Meet at the boat club gate. All levels welcome.',
    categoryId: 'sports',
    format: 'group',
    startsAt: at(0, 18),
    durationMins: 60,
    area: 'Ulsoor',
    venue: 'Ulsoor Lake boat club entrance',
    capacity: 16,
    joinPolicy: 'open',
    visibility: 'public',
    going: ['rahul', 'ananya', 'kabir'],
  },
  {
    key: 'pottery',
    host: 'meera',
    title: 'Weekend pottery workshop',
    description: 'Throw a bowl on the wheel. Clay and tools included. Wear clothes you can dirty.',
    categoryId: 'art',
    format: 'group',
    startsAt: at(5, 11),
    durationMins: 180,
    area: 'Jayanagar',
    venue: 'Clay Stories studio, 4th Block',
    capacity: 8,
    joinPolicy: 'approval',
    visibility: 'public',
    going: ['sneha'],
  },
  {
    key: 'biryani',
    host: 'kabir',
    title: 'Meghana’s biryani lunch club',
    description: 'Split a family pack, debate the spice level, leave happy. Vegetarians: paneer biryani works.',
    categoryId: 'food',
    format: 'group',
    startsAt: at(0, 13),
    durationMins: 75,
    area: 'Indiranagar',
    venue: 'Meghana Foods, 100 Feet Road',
    capacity: 6,
    joinPolicy: 'open',
    visibility: 'public',
    going: ['vikram', 'arjun', 'demo'],
  },
  {
    key: 'startupwalk',
    host: 'rahul',
    title: 'Koramangala founders walk',
    description: 'Walk-and-talk for builders. No decks. Share one problem you’re stuck on.',
    categoryId: 'tech',
    format: 'group',
    startsAt: at(3, 8),
    durationMins: 60,
    area: 'Koramangala',
    venue: 'Sony World Signal',
    capacity: 10,
    joinPolicy: 'open',
    visibility: 'verified_only',
    going: ['ananya'],
  },
  {
    key: 'chai',
    host: 'demo',
    title: 'Startup ideas over chai',
    description:
      'Small group of builders swapping ideas and feedback. No pitches, just honest conversations.',
    categoryId: 'tech',
    format: 'group',
    startsAt: at(1, 17, 30),
    durationMins: 90,
    area: 'HSR Layout',
    venue: 'Chai Point, 27th Main',
    capacity: 6,
    joinPolicy: 'approval',
    visibility: 'public',
    going: ['rahul'],
    requested: ['vikram'],
  },
  {
    key: 'kpop',
    host: 'kabir',
    title: 'K-pop dance practice',
    description:
      'Learning a new choreo together — beginners welcome. Bring water and shoes you can move in. Playlist shared in the chat.',
    categoryId: 'kpop',
    format: 'group',
    startsAt: at(2, 18),
    durationMins: 120,
    area: 'Indiranagar',
    venue: 'Studio Bounce, 100 Feet Road',
    capacity: 12,
    joinPolicy: 'open',
    visibility: 'public',
    emoji: '💜',
    going: ['meera', 'sneha'],
  },
  {
    key: 'bl',
    host: 'meera',
    title: 'BL drama watch night',
    description:
      'Cozy group watch of a short BL series. Snacks on me, spoilers strictly banned until after. Soft lighting, soft vibes.',
    categoryId: 'bl',
    format: 'group',
    startsAt: at(3, 20),
    durationMins: 150,
    area: 'Koramangala',
    venue: 'Meera’s place, 5th Block (exact pin after join)',
    capacity: 8,
    joinPolicy: 'approval',
    visibility: 'public',
    emoji: '💗',
    going: ['ananya', 'sneha'],
  },
  {
    key: 'date',
    host: 'ananya',
    title: 'Sunset coffee date',
    description:
      'Low-pressure first date: filter coffee, a walk around the lake, and zero small-talk quizzes. Looking for someone curious and kind.',
    categoryId: 'date',
    format: 'one_on_one',
    startsAt: at(1, 17, 30),
    durationMins: 90,
    area: 'Cubbon Park',
    venue: 'Third Wave / park benches nearby',
    capacity: 2,
    joinPolicy: 'approval',
    visibility: 'public',
    emoji: '💘',
    going: [],
  },
];

const CHATS: {
  plan?: string;
  dm?: [string, string];
  lines: [string, string][];
}[] = [
  {
    plan: 'boardgames',
    lines: [
      ['meera', 'Welcome everyone! Table is booked under "Meera" 🎲'],
      ['sneha', 'Can’t wait. Is anyone bringing Ticket to Ride?'],
      ['arjun', 'I have it, will bring!'],
      ['meera', 'Perfect. See you all at 7 ✨'],
    ],
  },
  {
    plan: 'chai',
    lines: [
      ['rahul', 'Thanks for approving! Looking forward to it.'],
      ['demo', 'Glad you’re in! Bring any idea you’re stuck on.'],
    ],
  },
  {
    dm: ['ananya', 'demo'],
    lines: [
      ['ananya', 'Hey! Saw you’re into design too 👋'],
      ['demo', 'Hi Ananya! Yes, mostly product & UI work.'],
      [
        'ananya',
        'I’m hosting a coffee chat on Thursday, would love to have you.',
      ],
    ],
  },
];

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  const db = app.get<Database>(DB);
  const identity = app.get(IdentityService, { strict: false });
  const profiles = app.get(ProfileService, { strict: false });
  const interests = app.get(InterestsService, { strict: false });
  const places = app.get(PlacesService, { strict: false });
  const verification = app.get(VerificationService, { strict: false });
  const location = app.get(LocationService, { strict: false });
  const activities = app.get(ActivityService, { strict: false });
  const messaging = app.get(MessagingService, { strict: false });
  const relay = app.get(OutboxRelay, { strict: false });

  await interests.ensureSystemCatalog();
  await places.ensureSeedPlaces();

  const placeByName = new Map(
    (await places.search('')).matches.map((p) => [p.name, p.id] as const),
  );

  if (await identity.userIdForPhone(PEOPLE[0]!.phone)) {
    // Refresh interest/place links on existing demo people without wiping chats/plans.
    for (const p of PEOPLE) {
      const id = await identity.userIdForPhone(p.phone);
      if (!id) continue;
      const placeIds = (p.places ?? [])
        .map((name) => placeByName.get(name))
        .filter((x): x is string => !!x);
      await profiles.updateProfile(id, {
        interests: p.interests,
        placeIds,
      });
    }
    await db.execute(
      sql`UPDATE profile.profiles SET last_seen_at = now() - (random() * interval '20 minutes')`,
    );
    console.log(
      'Catalog ready and demo interest/place matches refreshed. Delete .data/pglite to fully reseed.',
    );
    await app.close();
    return;
  }

  const ids: Record<string, string> = {};
  for (const p of PEOPLE) {
    const id = await db.transaction((tx) => identity.createUser(tx, p.phone));
    ids[p.key] = id;
    const placeIds = (p.places ?? [])
      .map((name) => placeByName.get(name))
      .filter((x): x is string => !!x);
    await profiles.updateProfile(id, {
      name: p.name,
      birthYear: p.birthYear,
      bio: p.bio,
      interests: p.interests,
      avatarColor: p.color,
      placeIds: placeIds.length ? placeIds : undefined,
    });
    await profiles.updatePrivacy(id, {
      showOnMap: p.onMap,
      whoCanMessage: p.whoCanMessage ?? 'verified',
    });
    for (const v of p.verified) await verification.start(id, v);
    await location.setLocation(id, p.at);
    if (p.vibe) await location.setVibe(id, p.vibe);
  }

  const planIds: Record<string, { id: string; conversationId: string }> = {};
  for (const plan of PLANS) {
    const { key: _k, host, going = [], requested = [], ...input } = plan;
    const created = await activities.create(ids[host]!, input);
    planIds[plan.key] = {
      id: created.id,
      conversationId: created.conversationId!,
    };
    for (const who of going) {
      await activities.join(ids[who]!, created.id);
      if (plan.joinPolicy === 'approval')
        await activities.decide(ids[host]!, created.id, ids[who]!, 'approve');
    }
    for (const who of requested) await activities.join(ids[who]!, created.id);
  }

  let n = 0;
  for (const chat of CHATS) {
    const conversationId = chat.plan
      ? planIds[chat.plan]!.conversationId
      : (await messaging.openDirect(ids[chat.dm![0]]!, ids[chat.dm![1]]!)).id;
    for (const [who, body] of chat.lines)
      await messaging.send(ids[who]!, conversationId, {
        clientMsgId: `seed-${++n}`,
        body,
      });
  }

  // Seeded joins/approvals emit outbox events (notifications); process them now.
  await relay.drain();
  // Let people look recently active so they show on the map.
  await db.execute(
    sql`UPDATE profile.profiles SET last_seen_at = now() - (random() * interval '20 minutes')`,
  );

  console.log(
    `Seeded ${PEOPLE.length} people, ${PLANS.length} plans and ${CHATS.length} chats.`,
  );
  console.log(
    'Sign in as the demo user with 90000 00000 (or a demo person: 90000 00001 … 08).',
  );
  await app.close();
}

await main();
