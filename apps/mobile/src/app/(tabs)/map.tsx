import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { FlatList, Text, TextInput, View, useWindowDimensions } from 'react-native';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CATEGORIES, MY_APPROX_GEO, VIBE_PRESETS } from '@/data/seed';
import { distanceLabel, whenLabel } from '@/lib/format';
import { activeLabel, distanceKm, liveVibe, timeLeft } from '@/lib/geo';
import { useApp } from '@/store/app-store';
import { confirm, toast } from '@/store/ui';
import { fonts, ON_SWATCH, radius, space, swatch, TAB_BAR_SPACE, useTheme } from '@/theme';
import { Avatar, IconButton } from '@/ui/components';
import { GatherMap } from '@/ui/map/GatherMap';
import type { MapPin } from '@/ui/map/types';
import { Sheet } from '@/ui/overlays';
import { Button, Chip, PressableScale, Row, Sticker, tap, Txt } from '@/ui/primitives';

type Filter = 'all' | 'people' | 'plans';
const CARD_W = 272;
const CARD_GAP = space.md;

export default function MapScreen() {
  const { c, dark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const me = useApp((s) => s.me);
  const users = useApp((s) => s.users);
  const activities = useApp((s) => s.activities);
  const blocked = useApp((s) => s.blockedIds);
  const updatePrivacy = useApp((s) => s.updatePrivacy);
  const setVibe = useApp((s) => s.setVibe);
  const openDirect = useApp((s) => s.openDirect);
  const createInstantPlan = useApp((s) => s.createInstantPlan);
  const setLocation = useApp((s) => s.setLocation);

  const [filter, setFilter] = useState<Filter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ geo: { lat: number; lng: number }; key: number } | undefined>();
  const [vibeSheet, setVibeSheet] = useState(false);
  const [now] = useState(Date.now);
  const list = useRef<FlatList<MapPin>>(null);

  const myVibe = liveVibe(me.vibe, now);
  const iAmVerified = me.badges.id || me.badges.photo;

  const { pins, cards } = useMemo(() => {
    const people: MapPin[] = users
      .filter((u) => u.mapGeo && !blocked.includes(u.id))
      .map((u) => {
        const v = liveVibe(u.vibe, now);
        return {
          kind: 'person' as const,
          id: u.id,
          geo: u.mapGeo!,
          name: u.name,
          swatch: u.avatarGradient,
          vibeEmoji: v?.emoji,
          vibeText: v?.text,
          verified: u.badges.id || u.badges.photo,
        };
      });
    const plans: MapPin[] = activities
      .filter((a) => !a.cancelled && !blocked.includes(a.hostId) && new Date(a.startsAt).getTime() > now)
      .filter((a) => iAmVerified || a.visibility !== 'verified_only' || a.myStatus !== 'none')
      .map((a) => {
        const cat = CATEGORIES.find((x) => x.id === a.categoryId)!;
        return {
          kind: 'plan' as const,
          id: a.id,
          geo: a.geo,
          emoji: a.emoji ?? cat.emoji,
          swatch: cat.gradient,
          title: a.title,
          soon: new Date(a.startsAt).getTime() - now < 6 * 3600_000,
        };
      });
    const shown = filter === 'people' ? people : filter === 'plans' ? plans : [...people, ...plans];
    const mePin: MapPin[] = me.privacy.showOnMap
      ? [{ kind: 'me', id: 'me', geo: MY_APPROX_GEO, name: me.name, swatch: me.avatarGradient, uri: me.photoUri, vibeEmoji: myVibe?.emoji }]
      : [];
    const sorted = [...shown].sort((a, b) => distanceKm(MY_APPROX_GEO, a.geo) - distanceKm(MY_APPROX_GEO, b.geo));
    return { pins: [...mePin, ...sorted], cards: sorted };
  }, [users, activities, blocked, filter, now, iAmVerified, me, myVibe]);

  const peopleCount = pins.filter((p) => p.kind === 'person').length;
  const vibingCount = users.filter((u) => u.mapGeo && !blocked.includes(u.id) && liveVibe(u.vibe, now)).length;

  const select = (id: string | null, fromList = false) => {
    setSelectedId(id);
    if (!id) return;
    const pin = pins.find((p) => p.id === id);
    if (pin) setFocus({ geo: pin.geo, key: Date.now() });
    const idx = cards.findIndex((p) => p.id === id);
    if (!fromList && idx >= 0) list.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.5 });
    tap();
  };

  const turnOnMap = () =>
    confirm({
      emoji: '📍',
      title: 'Show yourself on the map?',
      body: 'People nearby see a rough area (~500 m), never your exact spot. Turn it off any time in Privacy.',
      confirmLabel: 'Show me',
      onConfirm: async () => {
        try {
          await setLocation(MY_APPROX_GEO.lat, MY_APPROX_GEO.lng);
          await updatePrivacy({ showOnMap: true });
          toast("You're on the map ✶", 'success');
          setFocus({ geo: MY_APPROX_GEO, key: Date.now() });
        } catch (err) {
          toast(err instanceof Error ? err.message : 'Could not update map', 'danger');
        }
      },
    });

  const cardsBottom = TAB_BAR_SPACE - 18 + Math.max(0, insets.bottom - 12);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <GatherMap pins={pins} selectedId={selectedId} onSelect={(id) => select(id)} center={MY_APPROX_GEO} focus={focus} dark={dark} />

      {/* Top overlay */}
      <View
        style={{ position: 'absolute', top: insets.top + space.sm, left: space.lg, right: space.lg, gap: space.sm }}
        pointerEvents="box-none">
        <Row gap={space.sm} style={{ justifyContent: 'space-between' }}>
          <PressableScale onPress={() => router.navigate('/profile')} accessibilityLabel="Your profile">
            <Avatar name={me.name} gradient={me.avatarGradient} uri={me.photoUri} size={44} />
          </PressableScale>
          <Sticker fill={c.bg} offset={3} r={radius.pill} style={{ flexShrink: 1 }}>
            <Row gap={6} style={{ paddingHorizontal: space.md, height: 38 }}>
              <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: swatch.lime }} />
              <Text style={{ fontFamily: fonts.monoBold, fontSize: 11, color: c.text, letterSpacing: 0.4 }} numberOfLines={1}>
                LIVE · {peopleCount} NEARBY · {vibingCount} VIBING
              </Text>
            </Row>
          </Sticker>
          <IconButton name="locate" label="Re-center" onPress={() => setFocus({ geo: MY_APPROX_GEO, key: Date.now() })} />
        </Row>
        <Row gap={space.sm}>
          {(
            [
              ['all', 'Everything', '✶'],
              ['people', 'People', '🙋'],
              ['plans', 'Plans', '📍'],
            ] as const
          ).map(([v, l, e]) => (
            <Chip key={v} label={l} emoji={e} size="sm" selected={filter === v} onPress={() => setFilter(v)} />
          ))}
        </Row>

        {/* My visibility */}
        <Animated.View entering={FadeInDown.delay(150).springify()}>
          {!me.privacy.showOnMap ? (
            <PressableScale
              onPress={turnOnMap}
              sink={3}
              accessibilityRole="button"
              accessibilityLabel="You're invisible on the map. Show me.">
              <Sticker
                fill={swatch.yellow}
                offset={3}
                tilt={-1}
                r={radius.lg}
                borderColor={ON_SWATCH}
                shadowColor={c.ink}
                style={{ alignSelf: 'flex-start' }}>
                <Row gap={space.sm} style={{ paddingHorizontal: space.md, paddingVertical: 8 }}>
                  <Text style={{ fontSize: 18 }}>👻</Text>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: ON_SWATCH }}>You&apos;re invisible</Text>
                  <View style={{ backgroundColor: ON_SWATCH, borderRadius: 99, paddingHorizontal: 9, paddingVertical: 3 }}>
                    <Text style={{ fontFamily: fonts.monoBold, fontSize: 10, color: swatch.lime }}>SHOW ME</Text>
                  </View>
                </Row>
              </Sticker>
            </PressableScale>
          ) : (
            <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
              <PressableScale
                onPress={() => setVibeSheet(true)}
                sink={3}
                accessibilityRole="button"
                accessibilityLabel={myVibe ? `Your vibe: ${myVibe.text}. Edit` : 'Set your vibe'}>
                <Sticker
                  fill={swatch.lime}
                  offset={3}
                  tilt={-1}
                  r={radius.lg}
                  borderColor={ON_SWATCH}
                  shadowColor={c.ink}
                  style={{ alignSelf: 'flex-start' }}>
                  <Row gap={space.sm} style={{ paddingHorizontal: space.md, paddingVertical: 8 }}>
                    <Text style={{ fontSize: 18 }}>{myVibe?.emoji ?? '✶'}</Text>
                    <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: ON_SWATCH }}>{myVibe ? myVibe.text : 'Set your vibe'}</Text>
                    {myVibe ? (
                      <Text style={{ fontFamily: fonts.monoBold, fontSize: 10, color: ON_SWATCH }}>
                        {timeLeft(myVibe.expiresAt, now).toUpperCase()}
                      </Text>
                    ) : null}
                    <Ionicons name="pencil" size={13} color={ON_SWATCH} />
                  </Row>
                </Sticker>
              </PressableScale>
              {myVibe ? (
                <PressableScale
                  sink={3}
                  onPress={async () => {
                    try {
                      const id = await createInstantPlan();
                      tap('success');
                      toast('Instant hangout is live — ~45 min from now', 'success');
                      router.push(`/activity/${id}`);
                    } catch (err) {
                      toast(err instanceof Error ? err.message : 'Could not create hangout', 'danger');
                    }
                  }}
                  accessibilityLabel="Turn vibe into an instant hangout">
                  <Sticker
                    fill={swatch.cyan}
                    offset={3}
                    tilt={1}
                    r={radius.lg}
                    borderColor={ON_SWATCH}
                    shadowColor={c.ink}
                    style={{ alignSelf: 'flex-start' }}>
                    <Row gap={space.sm} style={{ paddingHorizontal: space.md, paddingVertical: 8 }}>
                      <Text style={{ fontSize: 16 }}>⚡</Text>
                      <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: ON_SWATCH }}>Make a hangout</Text>
                    </Row>
                  </Sticker>
                </PressableScale>
              ) : null}
            </Row>
          )}
        </Animated.View>
      </View>

      {/* Bottom card carousel */}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: cardsBottom }} pointerEvents="box-none">
        <Row
          gap={6}
          style={{
            alignSelf: 'center',
            marginBottom: space.sm,
            backgroundColor: c.bg,
            borderRadius: radius.pill,
            paddingHorizontal: 10,
            paddingVertical: 4,
            borderWidth: 1.5,
            borderColor: c.hairline,
          }}>
          <Ionicons name="lock-closed" size={10} color={c.textMuted} />
          <Text style={{ fontFamily: fonts.mono, fontSize: 10, color: c.textMuted }}>PEOPLE ARE SHOWN ~500 M OFF · NEVER EXACT</Text>
        </Row>
        <FlatList
          ref={list}
          horizontal
          data={cards}
          keyExtractor={(p) => p.id}
          showsHorizontalScrollIndicator={false}
          snapToInterval={CARD_W + CARD_GAP}
          decelerationRate="fast"
          contentContainerStyle={{
            paddingHorizontal: Math.max(space.lg, (width - CARD_W) / 2 - 40),
            gap: CARD_GAP,
            paddingBottom: 6,
            paddingTop: 4,
          }}
          getItemLayout={(_, index) => ({ length: CARD_W + CARD_GAP, offset: (CARD_W + CARD_GAP) * index, index })}
          onScrollToIndexFailed={() => {}}
          ListEmptyComponent={
            <Sticker offset={3} r={radius.xl} style={{ width: CARD_W }}>
              <View style={{ padding: space.lg }}>
                <Txt v="h3">Quiet around here</Txt>
                <Txt v="caption" color="textMuted">
                  Try another filter — or drop a plan yourself.
                </Txt>
              </View>
            </Sticker>
          }
          renderItem={({ item, index }) => {
            const selected = item.id === selectedId;
            const km = distanceKm(MY_APPROX_GEO, item.geo);
            if (item.kind === 'plan') {
              const a = activities.find((x) => x.id === item.id)!;
              return (
                <Animated.View entering={FadeInUp.delay(index * 40)}>
                  <PressableScale
                    onPress={() => (selected ? router.push(`/activity/${item.id}`) : select(item.id, true))}
                    sink={3}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.title}, ${whenLabel(a.startsAt)}`}>
                    <Sticker
                      offset={selected ? 5 : 3}
                      r={radius.xl}
                      fill={c.surface}
                      shadowColor={selected ? swatch.lime : c.ink}
                      style={{ width: CARD_W }}>
                      <Row gap={space.md} style={{ padding: space.md }}>
                        <View
                          style={{
                            width: 56,
                            height: 56,
                            borderRadius: 14,
                            backgroundColor: swatch[item.swatch],
                            borderWidth: 2,
                            borderColor: ON_SWATCH,
                            alignItems: 'center',
                            justifyContent: 'center',
                            transform: [{ rotate: '-6deg' }],
                          }}>
                          <Text style={{ fontSize: 28 }}>{item.emoji}</Text>
                        </View>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Txt v="mono" color="primaryText" upper numberOfLines={1}>
                            {whenLabel(a.startsAt)}
                          </Txt>
                          <Txt v="h3" numberOfLines={1}>
                            {item.title}
                          </Txt>
                          <Txt v="caption" color="textMuted" numberOfLines={1}>
                            {a.area} · {distanceLabel(km)} · {a.participantIds.length}/{a.capacity} going
                          </Txt>
                        </View>
                        <Ionicons name="arrow-forward-circle" size={28} color={c.text} />
                      </Row>
                    </Sticker>
                  </PressableScale>
                </Animated.View>
              );
            }
            if (item.kind !== 'person') return null;
            const u = users.find((x) => x.id === item.id)!;
            return (
              <Animated.View entering={FadeInUp.delay(index * 40)}>
                <Sticker
                  offset={selected ? 5 : 3}
                  r={radius.xl}
                  fill={c.surface}
                  shadowColor={selected ? swatch.lime : c.ink}
                  style={{ width: CARD_W }}>
                  <View style={{ padding: space.md, gap: space.sm }}>
                    <PressableScale
                      onPress={() => select(item.id, true)}
                      scaleTo={0.98}
                      style={{ gap: space.sm }}
                      accessibilityRole="button"
                      accessibilityLabel={`Show ${u.name} on the map${item.vibeText ? `, ${item.vibeText}` : ''}`}>
                      <Row gap={space.md}>
                        <Avatar name={u.name} gradient={u.avatarGradient} size={48} verified={item.verified} />
                        <View style={{ flex: 1 }}>
                          <Txt v="h3" numberOfLines={1}>
                            {u.name}
                            {u.age ? <Txt v="h3" color="textMuted">{`, ${u.age}`}</Txt> : null}
                          </Txt>
                          <Txt v="caption" color="textMuted" numberOfLines={1}>
                            ~{u.area} · {distanceLabel(km)} · {activeLabel(u.lastActiveMins)}
                          </Txt>
                          {typeof u.matchPct === 'number' ? (
                            <Txt v="mono" color="primaryText" upper>
                              {u.matchPct}% match
                              {u.sharedInterests?.length ? ` · ${u.sharedInterests.slice(0, 2).join(', ')}` : ''}
                            </Txt>
                          ) : null}
                        </View>
                      </Row>
                      {item.vibeText ? (
                        <View
                          style={{
                            alignSelf: 'flex-start',
                            backgroundColor: swatch.lime,
                            borderRadius: 10,
                            borderWidth: 2,
                            borderColor: ON_SWATCH,
                            paddingHorizontal: 8,
                            paddingVertical: 3,
                            transform: [{ rotate: '-1.5deg' }],
                          }}>
                          <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: ON_SWATCH }}>
                            {item.vibeEmoji} {item.vibeText}
                          </Text>
                        </View>
                      ) : (
                        <Txt v="caption" color="textFaint">
                          No vibe set — just around.
                        </Txt>
                      )}
                    </PressableScale>
                    <Row gap={space.sm}>
                      <Button
                        title="Say hi 👋"
                        size="md"
                        style={{ flex: 1 }}
                        onPress={async () => {
                          const cid = await openDirect(u.id);
                          router.push(`/chat/${cid}`);
                        }}
                      />
                      <IconButton name="person" label={`View ${u.name}'s profile`} onPress={() => router.push(`/user/${u.id}`)} />
                    </Row>
                  </View>
                </Sticker>
              </Animated.View>
            );
          }}
        />
      </View>

      <VibeSheet
        visible={vibeSheet}
        onClose={() => setVibeSheet(false)}
        current={myVibe}
        onSet={async (emoji, text, hours) => {
          try {
            await setVibe({ emoji, text, expiresAt: new Date(Date.now() + hours * 3600_000).toISOString(), hours });
            if (!me.privacy.showOnMap) {
              await setLocation(MY_APPROX_GEO.lat, MY_APPROX_GEO.lng);
              await updatePrivacy({ showOnMap: true });
            }
            setVibeSheet(false);
            toast(`Vibe posted for ${hours}h ${emoji}`, 'success');
          } catch (err) {
            toast(err instanceof Error ? err.message : 'Could not post vibe', 'danger');
          }
        }}
        onClear={async () => {
          try {
            await setVibe(null);
            setVibeSheet(false);
            toast('Vibe cleared.');
          } catch (err) {
            toast(err instanceof Error ? err.message : 'Could not clear vibe', 'danger');
          }
        }}
      />
    </View>
  );
}

function VibeSheet({
  visible,
  onClose,
  current,
  onSet,
  onClear,
}: {
  visible: boolean;
  onClose: () => void;
  current?: { emoji: string; text: string };
  onSet: (emoji: string, text: string, hours: number) => void;
  onClear: () => void;
}) {
  const { c } = useTheme();
  const [emoji, setEmoji] = useState(current?.emoji ?? VIBE_PRESETS[0]!.emoji);
  const [text, setText] = useState(current?.text ?? VIBE_PRESETS[0]!.text);
  const [hours, setHours] = useState(2);

  return (
    <Sheet visible={visible} onClose={onClose} title="What's your vibe?">
      <View style={{ gap: space.lg, paddingBottom: space.sm }}>
        <Txt v="body" color="textMuted">
          Shows on the map next to your bubble, then disappears on its own.
        </Txt>
        <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
          {VIBE_PRESETS.map((p) => (
            <Chip
              key={p.text}
              label={p.text}
              emoji={p.emoji}
              size="sm"
              selected={text === p.text}
              onPress={() => {
                setEmoji(p.emoji);
                setText(p.text);
              }}
            />
          ))}
        </Row>
        <Sticker offset={0} r={radius.lg} borderColor={c.hairline} style={{ marginRight: 0, marginBottom: 0 }}>
          <Row gap={space.sm} style={{ paddingHorizontal: space.md, height: 52 }}>
            <Text style={{ fontSize: 22 }}>{emoji}</Text>
            <TextInput
              value={text}
              onChangeText={setText}
              maxLength={40}
              placeholder="Or write your own…"
              placeholderTextColor={c.textFaint}
              selectionColor={c.primaryText}
              accessibilityLabel="Vibe text"
              style={[{ flex: 1, minWidth: 0, color: c.text, fontFamily: fonts.medium, fontSize: 15 }, { outlineStyle: 'none' } as object]}
            />
            <Txt v="mono" color="textFaint">
              {text.length}/40
            </Txt>
          </Row>
        </Sticker>
        <Row gap={space.sm}>
          <Txt v="tag" color="textMuted" upper>
            For
          </Txt>
          {[1, 2, 3].map((h) => (
            <Chip key={h} label={`${h}h`} size="sm" color="cyan" selected={hours === h} onPress={() => setHours(h)} />
          ))}
        </Row>
        <Row gap={space.md}>
          {current ? <Button title="Clear" variant="secondary" size="md" style={{ flex: 1 }} onPress={onClear} /> : null}
          <Button
            title="Post vibe ✶"
            size="md"
            style={{ flex: 2 }}
            disabled={text.trim().length < 2}
            onPress={() => onSet(emoji, text.trim(), hours)}
          />
        </Row>
      </View>
    </Sheet>
  );
}
