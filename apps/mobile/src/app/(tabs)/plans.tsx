import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import Animated, { FadeInDown, LinearTransition } from 'react-native-reanimated';

import { useApp } from '@/store/app-store';
import { space, TAB_BAR_SPACE, useTheme } from '@/theme';
import type { Activity } from '@/types/models';
import { ActivityRow } from '@/ui/activity-card';
import { EmptyState, ProfileButton, Segmented } from '@/ui/components';
import { Button, Row, Screen, Txt } from '@/ui/primitives';

type Tab = 'going' | 'hosting' | 'requested';

function bucket(iso: string, now: Date) {
  const d = new Date(iso);
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const days = Math.floor((d.getTime() - startToday) / 86_400_000);
  if (d.getTime() < now.getTime()) return 'Past';
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days < 7) return 'This week';
  return 'Later';
}

function groupByDay(list: Activity[], now: Date) {
  const order = ['Today', 'Tomorrow', 'This week', 'Later', 'Past'];
  const groups = new Map<string, Activity[]>();
  for (const a of list) {
    const key = bucket(a.startsAt, now);
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }
  return order.filter((k) => groups.has(k)).map((k) => ({ title: k, items: groups.get(k)! }));
}

export default function Plans() {
  const { c } = useTheme();
  const activities = useApp((s) => s.activities);
  const [tab, setTab] = useState<Tab>('going');
  const [now] = useState(() => new Date());

  const lists = useMemo(() => {
    const byDate = [...activities].sort((a, b) => +new Date(a.startsAt) - +new Date(b.startsAt));
    return {
      going: byDate.filter((a) => a.myStatus === 'approved'),
      hosting: byDate.filter((a) => a.myStatus === 'host'),
      requested: byDate.filter((a) => a.myStatus === 'requested'),
    };
  }, [activities]);

  const groups = groupByDay(lists[tab], now);
  const empty = {
    going: { emoji: '🗓️', title: 'No plans yet', body: 'Join something and it lands here.' },
    hosting: { emoji: '🎤', title: 'Be the host', body: 'Coffee, a trek, a board game night — someone nearby is waiting for this plan.' },
    requested: { emoji: '⏳', title: 'Nothing pending', body: 'Plans that need host approval show up here.' },
  }[tab];

  let i = 0;
  return (
    <Screen>
      <View style={{ paddingHorizontal: space.xl, paddingTop: space.md, gap: space.lg }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt v="display">Your plans</Txt>
          <ProfileButton />
        </Row>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'going', label: `Going ${lists.going.length}` },
            { value: 'hosting', label: `Hosting ${lists.hosting.length}` },
            { value: 'requested', label: `Pending ${lists.requested.length}` },
          ]}
        />
      </View>
      <ScrollView
        contentContainerStyle={{ paddingTop: space.xl, paddingBottom: TAB_BAR_SPACE, gap: space.md }}
        showsVerticalScrollIndicator={false}>
        {groups.length === 0 ? (
          <EmptyState
            {...empty}
            action={
              tab === 'hosting' ? (
                <Button title="Host a plan" size="md" onPress={() => router.push('/create')} />
              ) : (
                <Button title="Find something" size="md" variant="secondary" onPress={() => router.navigate('/')} />
              )
            }
          />
        ) : (
          groups.map((g) => (
            <View key={`${tab}-${g.title}`} style={{ gap: space.md, marginBottom: space.sm }}>
              <Row gap={space.sm} style={{ paddingHorizontal: space.xl }}>
                <Txt v="tag" color="textMuted" upper>
                  {g.title}
                </Txt>
                <View style={{ flex: 1, height: 2, backgroundColor: c.hairline }} />
              </Row>
              {g.items.map((a) => (
                <Animated.View key={`${tab}-${a.id}`} entering={FadeInDown.delay(i++ * 60).duration(400)} layout={LinearTransition}>
                  <ActivityRow a={a} />
                </Animated.View>
              ))}
            </View>
          ))
        )}
      </ScrollView>
    </Screen>
  );
}
