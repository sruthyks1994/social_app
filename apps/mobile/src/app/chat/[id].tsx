import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';

import { goBack } from '@/lib/nav';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInUp,
  FadeOutDown,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { clockTime } from '@/lib/format';
import { useApp } from '@/store/app-store';
import { fonts, ON_SWATCH, radius, space, stroke, swatch, useTheme } from '@/theme';
import type { Message } from '@/types/models';
import { Avatar, EmptyState, Header, IconButton } from '@/ui/components';
import { PressableScale, Row, tap, Txt } from '@/ui/primitives';

const QUICK = ['👋', '😂', '🔥', '🙌', '👀', '🫶', '🎉', '☕', '🏸', '✨'];

function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(today);
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}

function TypingDots() {
  const { c } = useTheme();
  return (
    <Row
      gap={4}
      style={{
        backgroundColor: c.surface,
        paddingHorizontal: 14,
        paddingVertical: 12,
        borderRadius: 18,
        borderBottomLeftRadius: 4,
        alignSelf: 'flex-start',
        borderWidth: 2,
        borderColor: c.hairline,
      }}>
      {[0, 1, 2].map((i) => (
        <Dot key={i} delay={i * 150} />
      ))}
    </Row>
  );
}
function Dot({ delay }: { delay: number }) {
  const v = useSharedValue(0);
  useEffect(() => {
    v.set(withDelay(delay, withRepeat(withSequence(withTiming(1, { duration: 300 }), withTiming(0, { duration: 300 })), -1)));
  }, [delay, v]);
  const s = useAnimatedStyle(() => ({ transform: [{ translateY: -4 * v.value }] }));
  return <Animated.View style={[{ width: 8, height: 8, borderRadius: 4, backgroundColor: swatch.lime }, s]} />;
}

export default function Chat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const me = useApp((s) => s.me);
  const convo = useApp((s) => s.conversations.find((x) => x.id === id));
  const allMessages = useApp((s) => s.messages);
  const users = useApp((s) => s.users);
  const typingId = useApp((s) => (id ? s.typing[id] : undefined));
  const blocked = useApp((s) => s.blockedIds);
  const loadMessages = useApp((s) => s.loadMessages);
  const markConversationRead = useApp((s) => s.markConversationRead);
  const sendMessage = useApp((s) => s.sendMessage);
  const [text, setText] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);

  const messages = useMemo(() => allMessages.filter((m) => m.conversationId === id).reverse(), [allMessages, id]);

  useEffect(() => {
    if (!id) return;
    void loadMessages(id).catch(() => undefined);
  }, [id, loadMessages]);

  useEffect(() => {
    if (id) void markConversationRead(id).catch(() => undefined);
  }, [id, markConversationRead, messages.length]);

  if (!convo) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
        <Header />
        <EmptyState emoji="💬" title="Chat not found" body="This conversation isn't available anymore." />
      </View>
    );
  }

  const other = convo.type === 'direct' ? users.find((u) => convo.memberIds.includes(u.id)) : undefined;
  const isBlocked = !!other && blocked.includes(other.id);
  const typingUser = typingId ? users.find((u) => u.id === typingId) : undefined;
  const nameOf = (uid: string) => users.find((u) => u.id === uid);

  const send = (body = text.trim()) => {
    if (!body) return;
    tap();
    sendMessage(convo.id, body);
    setText('');
  };

  const renderItem = ({ item, index }: { item: Message; index: number }) => {
    const mine = item.senderId === me.id;
    const older = messages[index + 1];
    const newer = messages[index - 1];
    const firstOfRun = !older || older.senderId !== item.senderId;
    const lastOfRun = !newer || newer.senderId !== item.senderId;
    const newDay = !older || new Date(older.createdAt).toDateString() !== new Date(item.createdAt).toDateString();
    const sender = nameOf(item.senderId);
    const emojiOnly = /^\p{Extended_Pictographic}{1,3}$/u.test(item.body.replace(/\s/g, ''));
    return (
      <View>
        {newDay ? (
          <Row gap={space.sm} style={{ marginVertical: space.lg }}>
            <View style={{ flex: 1, height: 2, backgroundColor: c.hairline }} />
            <View style={{ backgroundColor: c.ink, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 }}>
              <Text style={{ fontFamily: fonts.monoBold, fontSize: 10, color: c.bg, letterSpacing: 0.6 }}>
                {dayLabel(item.createdAt).toUpperCase()}
              </Text>
            </View>
            <View style={{ flex: 1, height: 2, backgroundColor: c.hairline }} />
          </Row>
        ) : null}
        <Animated.View
          entering={index === 0 ? FadeInUp.springify().damping(16) : undefined}
          style={{ marginTop: firstOfRun ? space.md : 3 }}>
          {!mine && convo.type === 'activity' && firstOfRun ? (
            <Txt v="mono" color="textMuted" style={{ marginLeft: 44, marginBottom: 4 }}>
              {sender?.name}
            </Txt>
          ) : null}
          <Row gap={space.sm} style={{ alignItems: 'flex-end', justifyContent: mine ? 'flex-end' : 'flex-start' }}>
            {!mine ? (
              <View style={{ width: 32 }}>
                {lastOfRun && sender ? <Avatar name={sender.name} gradient={sender.avatarGradient} size={32} /> : null}
              </View>
            ) : null}
            <View style={{ maxWidth: '76%' }}>
              {emojiOnly ? (
                <Text style={{ fontSize: 44, textAlign: mine ? 'right' : 'left' }}>{item.body}</Text>
              ) : (
                <View
                  style={[
                    styles.bubble,
                    mine
                      ? {
                          backgroundColor: swatch.lime,
                          borderColor: ON_SWATCH,
                          borderBottomRightRadius: lastOfRun ? 4 : 18,
                          opacity: item.status === 'sending' ? 0.7 : 1,
                        }
                      : { backgroundColor: c.surface, borderColor: c.hairline, borderBottomLeftRadius: lastOfRun ? 4 : 18 },
                  ]}>
                  <Text style={[styles.text, { color: mine ? ON_SWATCH : c.text }]}>{item.body}</Text>
                </View>
              )}
              {lastOfRun ? (
                <Row gap={4} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', marginTop: 4, marginHorizontal: 4 }}>
                  <Txt v="mono" color="textFaint" style={{ fontSize: 10 }}>
                    {clockTime(item.createdAt)}
                  </Txt>
                  {mine ? (
                    <Ionicons
                      name={item.status === 'sending' ? 'time-outline' : item.status === 'read' ? 'checkmark-done' : 'checkmark'}
                      size={13}
                      color={item.status === 'read' ? c.primaryText : c.textFaint}
                      accessibilityLabel={item.status === 'read' ? 'Read' : item.status === 'sending' ? 'Sending' : 'Sent'}
                    />
                  ) : null}
                </Row>
              ) : null}
            </View>
          </Row>
        </Animated.View>
      </View>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ paddingTop: insets.top, backgroundColor: c.bg, borderBottomWidth: stroke.thick, borderColor: c.ink }}>
        <Row style={{ paddingHorizontal: space.lg, paddingVertical: space.sm }} gap={space.md}>
          <IconButton name="arrow-back" label="Back" onPress={() => goBack()} />
          <PressableScale
            style={{ flex: 1 }}
            scaleTo={0.98}
            accessibilityRole="button"
            accessibilityLabel={other ? `View ${other.name}'s profile` : 'View plan details'}
            onPress={() => {
              if (other) router.push(`/user/${other.id}`);
              else if (convo.activityId) router.push(`/activity/${convo.activityId}`);
            }}>
            <Row gap={space.md}>
              {other ? (
                <Avatar name={other.name} gradient={other.avatarGradient} size={40} verified={other.badges.photo || other.badges.id} />
              ) : (
                <View style={[styles.groupIcon, { backgroundColor: swatch[convo.gradient], borderColor: c.ink }]}>
                  <Text style={{ fontSize: 20 }}>{convo.emoji}</Text>
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Txt v="h3" numberOfLines={1}>
                  {convo.title}
                </Txt>
                <Txt v="mono" color={typingUser ? 'primaryText' : 'textMuted'} numberOfLines={1}>
                  {typingUser
                    ? `${typingUser.name} is typing…`
                    : convo.type === 'activity'
                      ? `${convo.memberIds.length} MEMBERS`
                      : 'VIEW PROFILE'}
                </Txt>
              </View>
            </Row>
          </PressableScale>
        </Row>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FlatList
          inverted
          data={messages}
          keyExtractor={(m) => m.id}
          renderItem={renderItem}
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingVertical: space.lg }}
          keyboardDismissMode="interactive"
          ListHeaderComponent={
            typingUser ? (
              <Animated.View entering={FadeIn} style={{ marginTop: space.md, marginLeft: 40 }}>
                <TypingDots />
              </Animated.View>
            ) : undefined
          }
          ListFooterComponent={
            <View style={{ alignItems: 'center', paddingVertical: space.lg }}>
              <Row
                gap={6}
                style={{
                  borderWidth: 2,
                  borderStyle: 'dashed',
                  borderColor: c.hairline,
                  paddingHorizontal: space.md,
                  paddingVertical: 6,
                  borderRadius: radius.pill,
                }}>
                <Ionicons name="lock-closed" size={11} color={c.textMuted} />
                <Txt v="mono" color="textMuted">
                  YOUR NUMBER IS NEVER SHARED
                </Txt>
              </Row>
            </View>
          }
        />

        {isBlocked ? (
          <View style={{ padding: space.xl, paddingBottom: insets.bottom + space.lg, alignItems: 'center' }}>
            <Txt v="label" color="textMuted">
              You blocked {other?.name}. Unblock in Privacy settings.
            </Txt>
          </View>
        ) : (
          <View
            style={{
              backgroundColor: c.bg,
              borderTopWidth: stroke.thick,
              borderColor: c.ink,
              paddingBottom: Math.max(insets.bottom, space.md),
            }}>
            {emojiOpen ? (
              <Animated.View entering={FadeInDown.duration(200)} exiting={FadeOutDown.duration(150)}>
                <Row
                  gap={space.xs}
                  style={{ paddingHorizontal: space.md, paddingTop: space.md, flexWrap: 'wrap', justifyContent: 'space-between' }}>
                  {QUICK.map((e) => (
                    <PressableScale key={e} onPress={() => send(e)} scaleTo={0.8} accessibilityLabel={`Send ${e}`}>
                      <View style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
                        <Text style={{ fontSize: 26 }}>{e}</Text>
                      </View>
                    </PressableScale>
                  ))}
                </Row>
              </Animated.View>
            ) : null}
            <Row gap={space.sm} style={{ paddingHorizontal: space.md, paddingTop: space.sm, alignItems: 'flex-end' }}>
              <IconButton
                name={emojiOpen ? 'close' : 'happy'}
                label={emojiOpen ? 'Close emoji' : 'Quick emoji'}
                tone={emojiOpen ? 'lime' : 'surface'}
                onPress={() => setEmojiOpen((o) => !o)}
              />
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder="Say something…"
                placeholderTextColor={c.textFaint}
                selectionColor={c.primaryText}
                multiline
                onSubmitEditing={() => send()}
                blurOnSubmit={false}
                onKeyPress={(e) => {
                  // Web: Enter sends, Shift+Enter adds a new line.
                  const ne = e.nativeEvent as { key: string; shiftKey?: boolean };
                  if (Platform.OS === 'web' && ne.key === 'Enter' && !ne.shiftKey) {
                    (e as unknown as { preventDefault: () => void }).preventDefault();
                    send();
                  }
                }}
                accessibilityLabel="Message"
                style={[
                  {
                    flex: 1,
                    minWidth: 0,
                    maxHeight: 120,
                    minHeight: 44,
                    backgroundColor: c.surface,
                    borderRadius: 22,
                    borderWidth: 2,
                    borderColor: c.hairline,
                    paddingHorizontal: space.lg,
                    paddingTop: 11,
                    paddingBottom: 11,
                    color: c.text,
                    fontFamily: fonts.medium,
                    fontSize: 15,
                  },
                  { outlineStyle: 'none' } as object,
                ]}
              />
              {text.trim() ? (
                <Animated.View entering={ZoomIn.springify().damping(10)}>
                  <IconButton name="arrow-up" label="Send" tone="lime" onPress={() => send()} />
                </Animated.View>
              ) : null}
            </Row>
          </View>
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18, borderWidth: 2 },
  text: { fontFamily: 'SpaceGrotesk_500Medium', fontSize: 15, lineHeight: 21 },
  groupIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    transform: [{ rotate: '-5deg' }],
  },
});
