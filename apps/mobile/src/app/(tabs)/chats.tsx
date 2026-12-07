import { router } from 'expo-router';
import { useMemo } from 'react';
import { FlatList, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { timeAgo } from '@/lib/format';
import { useApp } from '@/store/app-store';
import { fonts, ON_SWATCH, space, stroke, swatch, TAB_BAR_SPACE, useTheme } from '@/theme';
import type { Conversation } from '@/types/models';
import { Avatar, EmptyState, ProfileButton } from '@/ui/components';
import { Divider, PressableScale, Row, Screen, Txt } from '@/ui/primitives';

function ConversationAvatar({ convo }: { convo: Conversation }) {
  const { c } = useTheme();
  if (convo.type === 'direct') return <Avatar name={convo.title} gradient={convo.gradient} size={54} />;
  return (
    <View
      style={{
        width: 54,
        height: 54,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: swatch[convo.gradient],
        borderWidth: stroke.thick,
        borderColor: c.ink,
        transform: [{ rotate: '-5deg' }],
      }}>
      <Text style={{ fontSize: 26 }}>{convo.emoji ?? '💬'}</Text>
    </View>
  );
}

export default function Chats() {
  const { c } = useTheme();
  const conversations = useApp((s) => s.conversations);
  const messages = useApp((s) => s.messages);
  const users = useApp((s) => s.users);
  const typing = useApp((s) => s.typing);

  const rows = useMemo(
    () =>
      conversations
        .map((cv) => {
          const msgs = messages.filter((m) => m.conversationId === cv.id);
          return { cv, last: msgs[msgs.length - 1] };
        })
        .sort((a, b) => +new Date(b.last?.createdAt ?? 0) - +new Date(a.last?.createdAt ?? 0)),
    [conversations, messages],
  );

  return (
    <Screen>
      <View style={{ paddingHorizontal: space.xl, paddingTop: space.md, paddingBottom: space.md }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt v="display">Chats</Txt>
          <ProfileButton />
        </Row>
      </View>
      <FlatList
        data={rows}
        keyExtractor={(r) => r.cv.id}
        contentContainerStyle={{ paddingBottom: TAB_BAR_SPACE }}
        ItemSeparatorComponent={() => <Divider inset={space.xl + 54 + space.md} />}
        ListEmptyComponent={
          <EmptyState emoji="💬" title="No chats yet" body="Join a plan to chat with the group, or say hi from someone's profile." />
        }
        renderItem={({ item: { cv, last }, index }) => {
          const meId = useApp.getState().me.id;
          const sender = last && last.senderId !== meId && cv.type === 'activity' ? users.find((u) => u.id === last.senderId)?.name : null;
          const isTyping = typing[cv.id];
          const preview = isTyping
            ? 'typing…'
            : last
              ? `${last.senderId === meId ? 'You: ' : sender ? `${sender}: ` : ''}${last.body}`
              : 'Say hello 👋';
          return (
            <Animated.View entering={FadeInDown.delay(index * 50).duration(400)}>
              <PressableScale
                onPress={() => router.push(`/chat/${cv.id}`)}
                scaleTo={0.98}
                accessibilityRole="button"
                accessibilityLabel={`${cv.title}${cv.unread ? `, ${cv.unread} unread` : ''}`}>
                <Row gap={space.md} style={{ paddingHorizontal: space.xl, paddingVertical: space.md }}>
                  <ConversationAvatar convo={cv} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <Txt v="h3" numberOfLines={1} style={{ flex: 1 }}>
                        {cv.title}
                      </Txt>
                      {last ? (
                        <Txt v="mono" color={cv.unread ? 'primaryText' : 'textFaint'}>
                          {timeAgo(last.createdAt)}
                        </Txt>
                      ) : null}
                    </Row>
                    <Row style={{ justifyContent: 'space-between' }} gap={space.sm}>
                      <Txt
                        v={cv.unread ? 'bodyMedium' : 'body'}
                        color={isTyping ? 'primaryText' : cv.unread ? 'text' : 'textMuted'}
                        numberOfLines={1}
                        style={{ flex: 1, fontSize: 14 }}>
                        {preview}
                      </Txt>
                      {cv.unread ? (
                        <View
                          style={{
                            minWidth: 24,
                            height: 22,
                            paddingHorizontal: 6,
                            borderRadius: 11,
                            backgroundColor: swatch.lime,
                            borderWidth: 2,
                            borderColor: c.ink,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}>
                          <Text style={{ fontFamily: fonts.monoBold, fontSize: 11, color: ON_SWATCH }}>{cv.unread}</Text>
                        </View>
                      ) : null}
                    </Row>
                  </View>
                </Row>
              </PressableScale>
            </Animated.View>
          );
        }}
      />
    </Screen>
  );
}
