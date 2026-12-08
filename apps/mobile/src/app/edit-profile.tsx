import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';

import { goBack } from '@/lib/nav';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useApp } from '@/store/app-store';
import { toast } from '@/store/ui';
import { fonts, ON_SWATCH, space, stroke, swatch, type SwatchName, useTheme } from '@/theme';
import type { PlaceFavorite } from '@/types/models';
import { Avatar, Header, Input } from '@/ui/components';
import { InterestPicker } from '@/ui/interest-picker';
import { Button, PressableScale, Row, Screen, tap, Txt } from '@/ui/primitives';

export default function EditProfile() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const me = useApp((s) => s.me);
  const update = useApp((s) => s.updateProfile);
  const uploadPhoto = useApp((s) => s.uploadPhoto);
  const [name, setName] = useState(me.name);
  const [bio, setBio] = useState(me.bio);
  const [color, setColor] = useState<SwatchName>(me.avatarGradient);
  const [interestIds, setInterestIds] = useState(me.interestIds ?? []);
  const [interests, setInterests] = useState(me.interests);
  const [placeIds, setPlaceIds] = useState(me.placeIds ?? []);
  const [places, setPlaces] = useState<PlaceFavorite[]>(me.places ?? []);
  const [photo, setPhoto] = useState<string | undefined>(me.photoUri);
  const [pendingPhoto, setPendingPhoto] = useState<{
    uri: string;
    base64?: string;
    contentType: 'image/jpeg' | 'image/png' | 'image/webp';
  } | null>(null);
  const [saving, setSaving] = useState(false);

  const valid = name.trim().length >= 2 && interests.length >= 3;

  const pickPhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
      exif: false,
      base64: true,
    });
    if (!res.canceled && res.assets[0]) {
      const asset = res.assets[0];
      const mime = (asset.mimeType ?? 'image/jpeg') as 'image/jpeg' | 'image/png' | 'image/webp';
      setPhoto(asset.uri);
      setPendingPhoto({
        uri: asset.uri,
        base64: asset.base64 ?? undefined,
        contentType: mime === 'image/png' || mime === 'image/webp' ? mime : 'image/jpeg',
      });
      tap('success');
    }
  };

  return (
    <Screen edges={['top']}>
      <Header title="Edit profile" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.xl, paddingBottom: 150 }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: 'center', gap: space.lg }}>
            <PressableScale onPress={pickPhoto} accessibilityRole="button" accessibilityLabel={photo ? 'Change photo' : 'Add photo'}>
              <View style={{ transform: [{ rotate: '-4deg' }] }}>
                <Avatar name={name} gradient={color} uri={photo} size={112} />
              </View>
              <View
                style={{
                  position: 'absolute',
                  right: -4,
                  bottom: -4,
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  backgroundColor: swatch.lime,
                  borderWidth: 2.5,
                  borderColor: c.ink,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                <Ionicons name="camera" size={20} color={ON_SWATCH} />
              </View>
            </PressableScale>
            <Row gap={space.md}>
              <PressableScale onPress={pickPhoto} accessibilityRole="button">
                <Txt v="label" color="primaryText" style={{ textDecorationLine: 'underline' }}>
                  {photo ? 'Change photo' : 'Add a photo'}
                </Txt>
              </PressableScale>
              {photo ? (
                <PressableScale onPress={() => setPhoto(undefined)} accessibilityRole="button">
                  <Txt v="label" color="textMuted" style={{ textDecorationLine: 'underline' }}>
                    Remove
                  </Txt>
                </PressableScale>
              ) : null}
            </Row>
            {!photo ? (
              <Row gap={space.sm} style={{ flexWrap: 'wrap', justifyContent: 'center' }}>
                {(Object.keys(swatch) as SwatchName[]).map((g) => (
                  <PressableScale
                    key={g}
                    onPress={() => setColor(g)}
                    scaleTo={0.85}
                    accessibilityLabel={`${g} color`}
                    accessibilityState={{ selected: color === g }}>
                    <View
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 10,
                        backgroundColor: swatch[g],
                        borderWidth: color === g ? 3 : stroke.thin,
                        borderColor: c.ink,
                        transform: [{ rotate: color === g ? '-10deg' : '0deg' }],
                      }}
                    />
                  </PressableScale>
                ))}
              </Row>
            ) : null}
            <Text style={{ fontFamily: fonts.mono, fontSize: 11, color: c.textFaint, textAlign: 'center' }}>
              LOCATION DATA IS STRIPPED FROM EVERY PHOTO
            </Text>
          </View>
          <Input label="First name" value={name} onChangeText={setName} maxLength={30} />
          <Input label="Bio" value={bio} onChangeText={setBio} multiline maxLength={160} />
          <View style={{ gap: space.sm }}>
            <Txt v="tag" color="textMuted" upper style={{ marginLeft: 4 }}>
              Interests · {interests.length}
            </Txt>
            <InterestPicker
              selectedIds={interestIds}
              selectedLabels={interests}
              placeIds={placeIds}
              places={places}
              onChange={(next) => {
                setInterestIds(next.interestIds);
                setInterests(next.labels);
                setPlaceIds(next.placeIds);
                setPlaces(next.places);
              }}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          padding: space.xl,
          paddingBottom: Math.max(insets.bottom, space.lg),
          backgroundColor: c.bg,
          borderTopWidth: stroke.thick,
          borderColor: c.ink,
        }}>
        <Button
          title={saving ? 'Saving…' : valid ? 'Save changes' : 'Pick at least 3 interests'}
          disabled={!valid || saving}
          onPress={async () => {
            setSaving(true);
            try {
              let photoUri = photo;
              if (pendingPhoto) {
                photoUri = await uploadPhoto(
                  pendingPhoto.uri,
                  pendingPhoto.contentType,
                  pendingPhoto.base64,
                );
              }
              await update({
                name: name.trim(),
                bio: bio.trim(),
                avatarGradient: color,
                interests,
                interestIds,
                placeIds,
                places,
                photoUri,
              });
              tap('success');
              toast('Profile saved', 'success');
              goBack();
            } catch (err) {
              toast(err instanceof Error ? err.message : 'Could not save profile', 'danger');
            } finally {
              setSaving(false);
            }
          }}
        />
      </View>
    </Screen>
  );
}
