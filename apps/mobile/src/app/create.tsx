import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';

import { goBack } from '@/lib/nav';
import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import Animated, { FadeInDown, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CATEGORIES } from '@/data/seed';
import { whenLabel } from '@/lib/format';
import { useApp } from '@/store/app-store';
import { toast } from '@/store/ui';
import { fonts, ON_SWATCH, radius, space, stroke, swatch, useTheme } from '@/theme';
import type { ActivityFormat, CategoryId, JoinPolicy } from '@/types/models';
import { IconButton, Input, Segmented, Stepper, ToggleRow } from '@/ui/components';
import { Button, Card, Chip, PressableScale, Row, Sticker, tap, Txt } from '@/ui/primitives';

const AREAS = ['HSR Layout', 'Koramangala', 'Indiranagar', 'Jayanagar', 'MG Road', 'Whitefield', 'Malleshwaram'];
const DURATIONS = [60, 90, 120, 180];

function nextSlots() {
  const out: Date[] = [];
  const base = new Date();
  base.setMinutes(0, 0, 0);
  for (const [dayOffset, hour] of [
    [0, 19],
    [1, 7],
    [1, 18],
    [2, 10],
    [3, 17],
    [5, 9],
  ] as const) {
    const d = new Date(base);
    d.setDate(d.getDate() + dayOffset);
    d.setHours(hour);
    if (d.getTime() > Date.now() + 30 * 60_000) out.push(d);
  }
  return out;
}

function Section({ n, title, children, delay = 0 }: { n: number; title: string; children: React.ReactNode; delay?: number }) {
  const { c } = useTheme();
  return (
    <Animated.View entering={FadeInDown.delay(delay).duration(450)} layout={LinearTransition} style={{ gap: space.md }}>
      <Row gap={space.sm}>
        <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: c.ink, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.monoBold, fontSize: 12, color: c.bg }}>{n}</Text>
        </View>
        <Txt v="h2">{title}</Txt>
      </Row>
      {children}
    </Animated.View>
  );
}

export default function Create() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const createActivity = useApp((s) => s.createActivity);
  const slots = useMemo(() => nextSlots(), []);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<CategoryId>('coffee');
  const [format, setFormat] = useState<ActivityFormat>('group');
  const [slot, setSlot] = useState(0);
  const [duration, setDuration] = useState(90);
  const [area, setArea] = useState(AREAS[0]!);
  const [venue, setVenue] = useState('');
  const [capacity, setCapacity] = useState(6);
  const [policy, setPolicy] = useState<JoinPolicy>('approval');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [loading, setLoading] = useState(false);

  const cat = CATEGORIES.find((x) => x.id === category)!;
  const missing = title.trim().length < 4 ? 'Add a title' : venue.trim().length < 3 ? 'Add a venue' : null;

  const publish = async () => {
    setLoading(true);
    try {
      const id = await createActivity({
        title: title.trim(),
        description: description.trim() || 'Come along — details in the group chat!',
        categoryId: category,
        format,
        startsAt: slots[slot]!.toISOString(),
        durationMins: duration,
        area,
        venue: venue.trim(),
        capacity: format === 'one_on_one' ? 2 : capacity,
        joinPolicy: policy,
        visibility: verifiedOnly ? 'verified_only' : 'public',
      });
      tap('success');
      toast("It's live! Nearby people can see it now ✶", 'success');
      router.dismiss();
      router.push(`/activity/${id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not create plan', 'danger');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Row
        style={{
          paddingTop: Platform.OS === 'ios' ? space.md : insets.top + space.sm,
          paddingHorizontal: space.lg,
          paddingBottom: space.sm,
          justifyContent: 'space-between',
        }}>
        <IconButton name="close" label="Close" onPress={() => goBack()} />
        <Txt v="h2">New plan</Txt>
        <View style={{ width: 44 }} />
      </Row>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={{ padding: space.xl, gap: space.xxl, paddingBottom: 150 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          {/* Live preview sticker */}
          <Animated.View entering={FadeInDown.duration(450)} layout={LinearTransition}>
            <Sticker fill={swatch[cat.gradient]} tilt={-2} offset={6} r={radius.xxl} borderColor={ON_SWATCH} shadowColor={c.ink}>
              <View style={{ padding: space.xl, minHeight: 160, justifyContent: 'flex-end', overflow: 'hidden' }}>
                <Text style={{ position: 'absolute', right: -4, top: -12, fontSize: 104, transform: [{ rotate: '-12deg' }] }}>
                  {cat.emoji}
                </Text>
                <View
                  style={{
                    alignSelf: 'flex-start',
                    backgroundColor: ON_SWATCH,
                    borderRadius: 6,
                    paddingHorizontal: 7,
                    paddingVertical: 3,
                    marginBottom: space.sm,
                  }}>
                  <Text style={{ fontFamily: fonts.monoBold, fontSize: 10, color: swatch.lime, letterSpacing: 0.6 }}>
                    {slots[slot] ? whenLabel(slots[slot]!.toISOString()).toUpperCase() : ''} · {area.toUpperCase()}
                  </Text>
                </View>
                <Text style={{ fontFamily: fonts.display, fontSize: 26, lineHeight: 30, color: ON_SWATCH }} numberOfLines={2}>
                  {title.trim() || 'Your big idea goes here'}
                </Text>
              </View>
            </Sticker>
          </Animated.View>

          <Section n={1} title="What's the plan?" delay={60}>
            <Input
              placeholder="Sunday cycle to Nandi Hills"
              value={title}
              onChangeText={setTitle}
              maxLength={60}
              accessibilityLabel="Title"
            />
            <Input
              placeholder="Pace, what to bring, cost split…"
              value={description}
              onChangeText={setDescription}
              multiline
              maxLength={500}
              accessibilityLabel="Description"
            />
          </Section>

          <Section n={2} title="Pick a vibe" delay={120}>
            <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
              {CATEGORIES.map((x) => (
                <Chip
                  key={x.id}
                  label={x.label}
                  emoji={x.emoji}
                  color={x.gradient}
                  selected={category === x.id}
                  onPress={() => setCategory(x.id)}
                  size="sm"
                />
              ))}
            </Row>
          </Section>

          <Section n={3} title="Who's it for?" delay={180}>
            <Segmented
              value={format}
              onChange={setFormat}
              options={[
                { value: 'group', label: '👥 Group' },
                { value: 'one_on_one', label: '🤝 One-on-one' },
              ]}
            />
            {format === 'group' ? (
              <Card>
                <Row style={{ justifyContent: 'space-between' }}>
                  <View>
                    <Txt v="h3">Crew size</Txt>
                    <Txt v="caption" color="textMuted">
                      Including you
                    </Txt>
                  </View>
                  <Stepper value={capacity} min={3} max={30} onChange={setCapacity} />
                </Row>
              </Card>
            ) : null}
          </Section>

          <Section n={4} title="When?" delay={240}>
            <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
              {slots.map((d, i) => (
                <Chip
                  key={d.toISOString()}
                  label={whenLabel(d.toISOString())}
                  color="cyan"
                  selected={slot === i}
                  onPress={() => setSlot(i)}
                  size="sm"
                />
              ))}
            </Row>
            <Row gap={space.sm}>
              <Txt v="tag" color="textMuted" upper>
                Lasts
              </Txt>
              {DURATIONS.map((d) => (
                <Chip
                  key={d}
                  label={d < 60 ? `${d}m` : `${d / 60}h`}
                  color="cyan"
                  selected={duration === d}
                  onPress={() => setDuration(d)}
                  size="sm"
                />
              ))}
            </Row>
          </Section>

          <Section n={5} title="Where?" delay={300}>
            <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
              {AREAS.map((x) => (
                <Chip key={x} label={x} color="pink" selected={area === x} onPress={() => setArea(x)} size="sm" />
              ))}
            </Row>
            <Input
              icon="location"
              placeholder="Exact venue, e.g. Third Wave Coffee, 27th Main"
              value={venue}
              onChangeText={setVenue}
              maxLength={80}
              accessibilityLabel="Venue"
            />
            <Row gap={space.sm} style={{ alignItems: 'flex-start' }}>
              <Ionicons name="eye-off" size={15} color={c.primaryText} style={{ marginTop: 1 }} />
              <Txt v="caption" color="primaryText" style={{ flex: 1 }}>
                Only the area is public. The exact venue unlocks for people you let in.
              </Txt>
            </Row>
          </Section>

          <Section n={6} title="Who gets in?" delay={360}>
            <Row gap={space.md} style={{ alignItems: 'stretch' }}>
              {(
                [
                  { v: 'approval', emoji: '✋', title: 'I approve', body: 'Review each request', tilt: -1.5 },
                  { v: 'open', emoji: '⚡', title: 'Instant', body: 'Anyone can hop in', tilt: 1.5 },
                ] as const
              ).map((o) => {
                const on = policy === o.v;
                return (
                  <PressableScale
                    key={o.v}
                    onPress={() => setPolicy(o.v)}
                    style={{ flex: 1 }}
                    sink={3}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}>
                    <Sticker
                      fill={on ? swatch.lime : c.surface}
                      offset={on ? 4 : 0}
                      tilt={on ? o.tilt : 0}
                      borderColor={on ? ON_SWATCH : c.hairline}
                      shadowColor={c.ink}>
                      <View style={{ padding: space.lg, gap: 4 }}>
                        <Text style={{ fontSize: 24 }}>{o.emoji}</Text>
                        <Text style={{ fontFamily: fonts.display, fontSize: 16, color: on ? ON_SWATCH : c.text }}>{o.title}</Text>
                        <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: on ? ON_SWATCH : c.textMuted }}>{o.body}</Text>
                      </View>
                    </Sticker>
                  </PressableScale>
                );
              })}
            </Row>
            <Card padded={false}>
              <ToggleRow
                icon="shield-checkmark"
                iconColor="violet"
                title="Verified people only"
                subtitle="Only photo- or ID-verified members"
                value={verifiedOnly}
                onChange={setVerifiedOnly}
              />
            </Card>
          </Section>
        </ScrollView>
      </KeyboardAvoidingView>

      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          paddingHorizontal: space.xl,
          paddingTop: space.md,
          paddingBottom: Math.max(insets.bottom, space.lg),
          backgroundColor: c.bg,
          borderTopWidth: stroke.thick,
          borderColor: c.ink,
        }}>
        <Button
          title={missing ?? 'Drop it  ✶'}
          onPress={publish}
          disabled={!!missing}
          loading={loading}
          accessibilityLabel={missing ? `${missing} to publish` : 'Publish plan'}
        />
      </View>
    </View>
  );
}
