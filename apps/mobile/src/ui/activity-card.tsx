import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { CATEGORIES } from '@/data/seed';
import { dayParts, distanceLabel, startsIn, whenLabel } from '@/lib/format';
import { useApp } from '@/store/app-store';
import { fonts, ON_SWATCH, radius, space, stroke, swatch, useTheme } from '@/theme';
import type { Activity } from '@/types/models';

import { AvatarStack } from './components';
import { Pill, PressableScale, Row, Sticker, Txt } from './primitives';

export function useActivityPeople(a: Activity) {
  const users = useApp((s) => s.users);
  const me = useApp((s) => s.me);
  return a.participantIds.map((id) => {
    if (id === me.id) return { name: me.name || 'You', gradient: me.avatarGradient, uri: me.photoUri };
    const u = users.find((x) => x.id === id);
    return { name: u?.name ?? '?', gradient: u?.avatarGradient ?? 'lime' };
  });
}

export function StatusPill({ a }: { a: Activity }) {
  if (a.cancelled) return <Pill label="Cancelled" tone="danger" />;
  if (a.myStatus === 'host') return <Pill label="Hosting" tone="violet" />;
  if (a.myStatus === 'approved')
    return <Pill label="Going" tone="success" icon={<Ionicons name="checkmark" size={11} color={ON_SWATCH} />} />;
  if (a.myStatus === 'requested') return <Pill label="Requested" tone="warning" />;
  return null;
}

/** Large tilted sticker card for horizontal carousels. */
export function FeatureActivityCard({ a, width = 264, tilt = 0 }: { a: Activity; width?: number; tilt?: number }) {
  const { c } = useTheme();
  const cat = CATEGORIES.find((x) => x.id === a.categoryId)!;
  const people = useActivityPeople(a);
  const { day, month } = dayParts(a.startsAt);
  const soon = startsIn(a.startsAt);
  const spots = a.capacity - a.participantIds.length;

  return (
    <PressableScale
      onPress={() => router.push(`/activity/${a.id}`)}
      sink={3}
      accessibilityRole="button"
      accessibilityLabel={`${a.title}, ${whenLabel(a.startsAt)}`}>
      <Sticker tilt={tilt} r={radius.xxl} offset={5} style={{ width }}>
        <View style={[styles.cover, { backgroundColor: swatch[cat.gradient] }]}>
          <Text style={styles.coverEmoji}>{a.emoji ?? cat.emoji}</Text>
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <View style={styles.dateBlock}>
              <Text style={styles.dateMonth}>{month}</Text>
              <Text style={styles.dateDay}>{day}</Text>
            </View>
            {soon ? <Pill tone="ink" label={soon} icon={<Ionicons name="flash" size={10} color={c.bg} />} /> : null}
          </Row>
          <Row gap={6}>
            <Pill tone="neutral" label={cat.label} />
            {a.format === 'one_on_one' ? <Pill tone="neutral" label="1:1" /> : null}
            {a.visibility === 'verified_only' ? (
              <Pill tone="neutral" label="Verified" icon={<Ionicons name="shield-checkmark" size={10} color={c.text} />} />
            ) : null}
          </Row>
        </View>
        <View style={{ padding: space.lg, gap: 6, borderTopWidth: stroke.thick, borderColor: c.ink }}>
          <Txt v="h2" numberOfLines={1}>
            {a.title}
          </Txt>
          <Txt v="mono" color="textMuted" numberOfLines={1} upper>
            {a.area} · {distanceLabel(a.distanceKm)}
          </Txt>
          <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
            <AvatarStack people={people} size={26} />
            {a.myStatus !== 'none' ? (
              <StatusPill a={a} />
            ) : (
              <Txt v="mono" color={spots <= 2 ? 'accent' : 'textMuted'}>
                {spots <= 0 ? 'FULL' : `${spots} LEFT`}
              </Txt>
            )}
          </Row>
        </View>
      </Sticker>
    </PressableScale>
  );
}

/** Compact sticker row for vertical lists. */
export function ActivityRow({ a }: { a: Activity }) {
  const cat = CATEGORIES.find((x) => x.id === a.categoryId)!;
  const people = useActivityPeople(a);
  const spots = a.capacity - a.participantIds.length;

  return (
    <PressableScale
      onPress={() => router.push(`/activity/${a.id}`)}
      sink={3}
      style={{ marginHorizontal: space.xl, opacity: a.cancelled ? 0.5 : 1 }}
      accessibilityRole="button"
      accessibilityLabel={`${a.title}, ${whenLabel(a.startsAt)}`}>
      <Sticker offset={4}>
        <Row gap={space.md} style={{ padding: space.md, alignItems: 'stretch' }}>
          <View style={[styles.thumb, { backgroundColor: swatch[cat.gradient] }]}>
            <Text style={{ fontSize: 34 }}>{a.emoji ?? cat.emoji}</Text>
          </View>
          <View style={{ flex: 1, gap: 3, justifyContent: 'center' }}>
            <Txt v="mono" color="primaryText" upper>
              {whenLabel(a.startsAt)}
            </Txt>
            <Txt v="h3" numberOfLines={1}>
              {a.title}
            </Txt>
            <Txt v="caption" color="textMuted" numberOfLines={1}>
              {a.area} · {distanceLabel(a.distanceKm)} · {a.format === 'one_on_one' ? '1:1' : `${a.participantIds.length}/${a.capacity}`}
            </Txt>
            <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
              <AvatarStack people={people} size={22} max={3} />
              {a.myStatus !== 'none' || a.cancelled ? (
                <StatusPill a={a} />
              ) : spots <= 2 ? (
                <Txt v="mono" color="accent">
                  {spots <= 0 ? 'FULL' : `ONLY ${spots} LEFT`}
                </Txt>
              ) : null}
            </Row>
          </View>
        </Row>
      </Sticker>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  cover: { height: 140, padding: space.md, justifyContent: 'space-between', overflow: 'hidden' },
  coverEmoji: { position: 'absolute', right: 4, bottom: -8, fontSize: 92, transform: [{ rotate: '-14deg' }] },
  dateBlock: { backgroundColor: ON_SWATCH, borderRadius: 10, paddingHorizontal: 9, paddingVertical: 5, alignItems: 'center', minWidth: 46 },
  dateMonth: { fontFamily: fonts.monoBold, fontSize: 10, color: swatch.lime, letterSpacing: 1 },
  dateDay: { fontFamily: fonts.display, fontSize: 20, lineHeight: 22, color: '#F4F4EE' },
  thumb: {
    width: 78,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: ON_SWATCH,
    minHeight: 96,
  },
});
