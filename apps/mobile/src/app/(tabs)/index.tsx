import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeInRight } from 'react-native-reanimated';

import { CATEGORIES } from '@/data/seed';
import { greeting } from '@/lib/format';
import { useApp } from '@/store/app-store';
import { fonts, ON_SWATCH, radius, space, swatch, TAB_BAR_SPACE, useTheme } from '@/theme';
import type { Activity, CategoryId } from '@/types/models';
import { ActivityRow, FeatureActivityCard } from '@/ui/activity-card';
import { Avatar, EmptyState, IconButton, SectionHeader } from '@/ui/components';
import { Sheet } from '@/ui/overlays';
import { Button, Chip, PressableScale, Row, Screen, Sticker, Txt } from '@/ui/primitives';
import { ActivityRowSkeleton, FeatureCardSkeleton } from '@/ui/skeleton';

type When = 'any' | 'today' | 'weekend' | 'week';
type Filters = { when: When; maxKm: number; format: 'any' | 'group' | 'one_on_one'; verifiedHosts: boolean; openOnly: boolean };
const DEFAULT_FILTERS: Filters = { when: 'any', maxKm: 10, format: 'any', verifiedHosts: false, openOnly: false };
const TILTS = [-2.5, 2, -1.5, 2.5, -2, 1.5];

export default function Discover() {
  const { c } = useTheme();
  const me = useApp((s) => s.me);
  const activities = useApp((s) => s.activities);
  const suggestedPeople = useApp((s) => s.suggestedPeople);
  const blocked = useApp((s) => s.blockedIds);
  const unreadNotifs = useApp((s) => s.notifications.filter((n) => !n.read).length);
  const loadFeed = useApp((s) => s.loadFeed);
  const bootstrap = useApp((s) => s.bootstrap);
  const [cat, setCat] = useState<CategoryId | 'all'>('all');
  const [q, setQ] = useState('');
  const [qDebounced, setQDebounced] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [draft, setDraft] = useState<Filters>(DEFAULT_FILTERS);
  const [sheet, setSheet] = useState(false);
  const [now] = useState(Date.now);

  useEffect(() => {
    const t = setTimeout(() => setQDebounced(q), 280);
    return () => clearTimeout(t);
  }, [q]);

  const fetchFeed = useCallback(async () => {
    await loadFeed({
      radiusKm: filters.maxKm,
      category: cat === 'all' ? undefined : cat,
      q: qDebounced,
      when: filters.when,
      format: filters.format,
      verifiedHosts: filters.verifiedHosts,
      openOnly: filters.openOnly,
    });
  }, [loadFeed, filters, cat, qDebounced]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        await fetchFeed();
      } catch {
        /* offline / auth */
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchFeed]);

  const activeFilters =
    (filters.when !== 'any' ? 1 : 0) +
    (filters.maxKm !== 10 ? 1 : 0) +
    (filters.format !== 'any' ? 1 : 0) +
    (filters.verifiedHosts ? 1 : 0) +
    (filters.openOnly ? 1 : 0);

  const visible = useMemo(() => {
    return activities
      .filter((a) => !a.cancelled && !blocked.includes(a.hostId) && new Date(a.startsAt).getTime() > now)
      .sort((a, b) => +new Date(a.startsAt) - +new Date(b.startsAt));
  }, [activities, blocked, now]);

  const soon = visible.filter((a) => +new Date(a.startsAt) - now < 48 * 3600_000).slice(0, 6);
  const rest = visible.filter((a) => !soon.includes(a));

  const refresh = async () => {
    setRefreshing(true);
    try {
      await bootstrap();
      await fetchFeed();
    } catch {
      /* offline / auth */
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <Screen>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: TAB_BAR_SPACE }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={swatch.lime}
            colors={[ON_SWATCH]}
            progressBackgroundColor={swatch.lime}
            onRefresh={refresh}
          />
        }>
        <Animated.View entering={FadeInDown.duration(500)}>
          <Row style={{ paddingHorizontal: space.xl, paddingTop: space.md, justifyContent: 'space-between' }}>
            <Row gap={space.md} style={{ flex: 1 }}>
              <PressableScale onPress={() => router.navigate('/profile')} accessibilityLabel="Your profile">
                <Avatar
                  name={me.name}
                  gradient={me.avatarGradient}
                  uri={me.photoUri}
                  size={46}
                  verified={me.badges.photo || me.badges.id}
                />
              </PressableScale>
              <View style={{ flex: 1 }}>
                <Txt v="mono" color="textMuted" upper>
                  {greeting()}
                </Txt>
                <Txt v="h2" numberOfLines={1}>
                  {me.name || 'there'} ✌️
                </Txt>
              </View>
            </Row>
            <IconButton
              name="notifications-outline"
              label="Notifications"
              badge={unreadNotifs}
              onPress={() => router.push('/notifications')}
            />
          </Row>

          <View style={{ paddingHorizontal: space.xl, marginTop: space.xl }}>
            <Text style={{ fontFamily: fonts.display, fontSize: 34, lineHeight: 40, letterSpacing: -1, color: c.text }}>
              What&apos;s the{'\n'}
              <Text style={{ backgroundColor: swatch.lime, color: ON_SWATCH }}> plan, </Text>
              <Text> {(me.name || 'friend').split(' ')[0]}?</Text>
            </Text>
            <Row gap={6} style={{ marginTop: space.sm }}>
              <Ionicons name="navigate" size={13} color={c.primaryText} />
              <Txt v="mono" color="primaryText" upper>
                HSR Layout · within {filters.maxKm} km
              </Txt>
            </Row>
          </View>

          <Row gap={space.sm} style={{ marginHorizontal: space.xl, marginTop: space.lg }}>
            <Sticker offset={0} r={radius.lg} borderColor={c.hairline} style={{ flex: 1, marginRight: 0, marginBottom: 0 }}>
              <Row gap={space.sm} style={{ paddingHorizontal: space.lg, height: 50 }}>
                <Ionicons name="search" size={18} color={c.textFaint} />
                <TextInput
                  value={q}
                  onChangeText={setQ}
                  placeholder="Search plans or areas"
                  placeholderTextColor={c.textFaint}
                  selectionColor={c.primaryText}
                  style={[
                    { flex: 1, minWidth: 0, color: c.text, fontFamily: fonts.medium, fontSize: 15 },
                    { outlineStyle: 'none' } as object,
                  ]}
                  returnKeyType="search"
                  accessibilityLabel="Search"
                />
                {q ? <IconButton name="close" label="Clear search" tone="plain" size={30} onPress={() => setQ('')} /> : null}
              </Row>
            </Sticker>
            <PressableScale
              onPress={() => {
                setDraft(filters);
                setSheet(true);
              }}
              sink={3}
              accessibilityLabel={`Filters${activeFilters ? `, ${activeFilters} active` : ''}`}
              accessibilityRole="button">
              <Sticker fill={activeFilters ? swatch.lime : c.surface} offset={3} r={radius.lg}>
                <View style={{ width: 50, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="options" size={20} color={activeFilters ? ON_SWATCH : c.text} />
                </View>
              </Sticker>
              {activeFilters ? (
                <View
                  style={{
                    position: 'absolute',
                    top: -6,
                    right: -2,
                    backgroundColor: swatch.pink,
                    borderRadius: 9,
                    minWidth: 18,
                    height: 18,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderWidth: 2,
                    borderColor: c.ink,
                  }}>
                  <Text style={{ fontFamily: fonts.monoBold, fontSize: 10, color: ON_SWATCH }}>{activeFilters}</Text>
                </View>
              ) : null}
            </PressableScale>
          </Row>
        </Animated.View>

        {suggestedPeople.filter((u) => !blocked.includes(u.id) && (u.matchPct ?? 0) > 0).length ? (
          <Animated.View entering={FadeInDown.delay(60).duration(450)} style={{ marginTop: space.md }}>
            <SectionHeader title="People for you" />
            <FlatList
              horizontal
              data={suggestedPeople
                .filter((u) => !blocked.includes(u.id))
                .sort((a, b) => (b.matchPct ?? 0) - (a.matchPct ?? 0))
                .slice(0, 12)}
              keyExtractor={(u) => u.id}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: space.xl, gap: space.md, paddingBottom: space.sm }}
              renderItem={({ item: u, index }) => (
                <Animated.View entering={FadeInRight.delay(index * 40)}>
                  <PressableScale onPress={() => router.push(`/user/${u.id}`)} accessibilityLabel={`${u.name}, ${u.matchPct ?? 0}% match`}>
                    <Sticker offset={3} r={radius.xl} style={{ width: 168 }}>
                      <View style={{ padding: space.md, gap: space.sm }}>
                        <Avatar name={u.name} gradient={u.avatarGradient} size={44} verified={u.badges.photo || u.badges.id} />
                        <Txt v="h3" numberOfLines={1}>
                          {u.name}
                        </Txt>
                        <Txt v="mono" color="primaryText" upper>
                          {u.matchPct ?? 0}% match
                        </Txt>
                        <Txt v="caption" color="textMuted" numberOfLines={2}>
                          {(u.sharedInterests ?? u.interests).slice(0, 3).join(' · ') || u.area || 'Nearby'}
                        </Txt>
                      </View>
                    </Sticker>
                  </PressableScale>
                </Animated.View>
              )}
            />
          </Animated.View>
        ) : null}

        <Animated.View entering={FadeIn.delay(100).duration(400)} style={{ marginTop: space.lg }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.xl, gap: space.sm }}>
            <Chip label="All" selected={cat === 'all'} onPress={() => setCat('all')} />
            {CATEGORIES.map((item) => (
              <Chip
                key={item.id}
                label={item.label}
                emoji={item.emoji}
                selected={cat === item.id}
                onPress={() => setCat(item.id)}
              />
            ))}
          </ScrollView>
        </Animated.View>

        {loading ? (
          <View style={{ marginTop: space.xl, paddingHorizontal: space.xl, gap: space.md }}>
            <FeatureCardSkeleton />
            <ActivityRowSkeleton />
            <ActivityRowSkeleton />
          </View>
        ) : visible.length === 0 ? (
          <Animated.View entering={FadeIn.duration(400)} style={{ paddingHorizontal: space.xl, marginTop: space.xxl }}>
            <EmptyState
              emoji="🗺️"
              title="Nothing nearby yet"
              body="Widen the distance filter, or be the one who posts the first plan."
              action={<Button title="Create a plan" onPress={() => router.push('/create')} />}
            />
          </Animated.View>
        ) : (
          <Animated.View entering={FadeIn.duration(400)} style={{ marginTop: space.xl }}>
            {soon.length > 0 ? (
              <View style={{ marginBottom: space.xl }}>
                <SectionHeader title="Happening soon" count={soon.length} />
                <FlatList
                  horizontal
                  data={soon}
                  keyExtractor={(a: Activity) => a.id}
                  showsHorizontalScrollIndicator={false}
                  snapToInterval={264 + space.lg + 5}
                  decelerationRate="fast"
                  contentContainerStyle={{ paddingHorizontal: space.xl, gap: space.lg, paddingBottom: space.lg, paddingTop: space.sm }}
                  renderItem={({ item, index }) => (
                    <Animated.View
                      entering={FadeInRight.delay(80 + index * 80)
                        .duration(500)
                        .springify()}>
                      <FeatureActivityCard a={item} tilt={TILTS[index % TILTS.length]} />
                    </Animated.View>
                  )}
                />
              </View>
            ) : null}

            {rest.length > 0 ? (
              <View>
                <SectionHeader title="More near you" count={rest.length} />
                <View style={{ gap: space.md, paddingHorizontal: space.xl }}>
                  {rest.map((a, i) => (
                    <Animated.View key={a.id} entering={FadeInDown.delay(120 + i * 60).duration(450)}>
                      <ActivityRow a={a} />
                    </Animated.View>
                  ))}
                </View>
              </View>
            ) : null}
          </Animated.View>
        )}
      </ScrollView>

      <Sheet visible={sheet} onClose={() => setSheet(false)} title="Filters">
        <ScrollView contentContainerStyle={{ gap: space.xl, paddingBottom: space.md }} showsVerticalScrollIndicator={false}>
          <View style={{ gap: space.sm }}>
            <Txt v="tag" color="textMuted" upper>
              When
            </Txt>
            <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
              {(
                [
                  ['any', 'Anytime'],
                  ['today', 'Today'],
                  ['weekend', 'This weekend'],
                  ['week', 'Next 7 days'],
                ] as const
              ).map(([v, l]) => (
                <Chip key={v} label={l} size="sm" selected={draft.when === v} onPress={() => setDraft({ ...draft, when: v })} />
              ))}
            </Row>
          </View>
          <View style={{ gap: space.sm }}>
            <Txt v="tag" color="textMuted" upper>
              Distance
            </Txt>
            <Row gap={space.sm}>
              {[2, 5, 10].map((km) => (
                <Chip
                  key={km}
                  label={`≤ ${km} km`}
                  size="sm"
                  color="cyan"
                  selected={draft.maxKm === km}
                  onPress={() => setDraft({ ...draft, maxKm: km })}
                />
              ))}
            </Row>
          </View>
          <View style={{ gap: space.sm }}>
            <Txt v="tag" color="textMuted" upper>
              Format
            </Txt>
            <Row gap={space.sm}>
              {(
                [
                  ['any', 'Any'],
                  ['group', '👥 Group'],
                  ['one_on_one', '🤝 1:1'],
                ] as const
              ).map(([v, l]) => (
                <Chip
                  key={v}
                  label={l}
                  size="sm"
                  color="pink"
                  selected={draft.format === v}
                  onPress={() => setDraft({ ...draft, format: v })}
                />
              ))}
            </Row>
          </View>
          <View style={{ gap: space.sm }}>
            <Txt v="tag" color="textMuted" upper>
              Vibe check
            </Txt>
            <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
              <Chip
                label="Verified hosts only"
                emoji="🛡️"
                size="sm"
                color="violet"
                selected={draft.verifiedHosts}
                onPress={() => setDraft({ ...draft, verifiedHosts: !draft.verifiedHosts })}
              />
              <Chip
                label="Instant join"
                emoji="⚡"
                size="sm"
                color="yellow"
                selected={draft.openOnly}
                onPress={() => setDraft({ ...draft, openOnly: !draft.openOnly })}
              />
            </Row>
          </View>
          <Row gap={space.md} style={{ marginTop: space.sm }}>
            <Button title="Reset" variant="secondary" size="md" style={{ flex: 1 }} onPress={() => setDraft(DEFAULT_FILTERS)} />
            <Button
              title="Show results"
              size="md"
              style={{ flex: 2 }}
              onPress={() => {
                setFilters(draft);
                setSheet(false);
              }}
            />
          </Row>
        </ScrollView>
      </Sheet>
    </Screen>
  );
}
