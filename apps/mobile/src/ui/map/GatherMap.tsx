import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Circle, Marker, type MapStyleElement } from 'react-native-maps';

import { FUZZ_RADIUS_M } from '@/lib/geo';
import { initials } from '@/lib/format';
import { fonts, ON_SWATCH, swatch } from '@/theme';

import type { GatherMapProps, MapPin } from './types';

/** Native map (Apple Maps on iOS, Google Maps on Android) with sticker-style custom markers. */

const PAPER = '#F4F4EE';

// Android (Google Maps) dark style tuned to the acid palette. iOS uses `userInterfaceStyle`.
const DARK_STYLE: MapStyleElement[] = [
  { elementType: 'geometry', stylers: [{ color: '#151515' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#8a8a82' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#0a0a0a' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#262626' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#333333' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0b1f24' }] },
  { featureType: 'landscape.natural', elementType: 'geometry', stylers: [{ color: '#121812' }] },
];

function PinView({ pin, selected }: { pin: MapPin; selected: boolean }) {
  const scale = selected ? 1.18 : 1;
  if (pin.kind === 'plan') {
    return (
      <View style={{ padding: 6, transform: [{ scale }] }}>
        <View style={[styles.shadowSq, { backgroundColor: PAPER }]} />
        <View style={[styles.planSq, { backgroundColor: swatch[pin.swatch] }]}>
          <Text style={{ fontSize: 22 }}>{pin.emoji}</Text>
        </View>
        {pin.soon ? <View style={styles.soonDot} /> : null}
      </View>
    );
  }
  const isMe = pin.kind === 'me';
  return (
    <View style={{ alignItems: 'center', padding: 6, transform: [{ scale }] }}>
      {pin.vibeEmoji ? (
        <View style={styles.vibe}>
          <Text style={{ fontSize: 14 }}>{pin.vibeEmoji}</Text>
        </View>
      ) : null}
      <View
        style={[
          styles.avatar,
          { backgroundColor: swatch[pin.swatch], borderColor: isMe ? swatch.lime : ON_SWATCH, borderWidth: isMe ? 3.5 : 2.5 },
        ]}>
        {pin.uri ? (
          <Image source={{ uri: pin.uri }} style={StyleSheet.absoluteFill} />
        ) : (
          <Text style={{ fontFamily: fonts.display, fontSize: 15, color: ON_SWATCH }}>{isMe ? 'YOU' : initials(pin.name)}</Text>
        )}
      </View>
    </View>
  );
}

export function GatherMap({ pins, selectedId, onSelect, center, focus, dark }: GatherMapProps) {
  const ref = useRef<MapView>(null);
  // Custom marker views are snapshotted; let them render once, then stop tracking for performance.
  const [tracking, setTracking] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setTracking(false), 800);
    return () => clearTimeout(t);
  }, [pins.length, selectedId]);

  useEffect(() => {
    if (!focus) return;
    ref.current?.animateToRegion(
      { latitude: focus.geo.lat - 0.006, longitude: focus.geo.lng, latitudeDelta: 0.045, longitudeDelta: 0.045 },
      450,
    );
  }, [focus]);

  return (
    <MapView
      ref={ref}
      style={StyleSheet.absoluteFill}
      initialRegion={{ latitude: center.lat + 0.03, longitude: center.lng - 0.02, latitudeDelta: 0.09, longitudeDelta: 0.09 }}
      userInterfaceStyle={dark ? 'dark' : 'light'}
      customMapStyle={dark ? DARK_STYLE : []}
      showsPointsOfInterests={false}
      showsCompass={false}
      toolbarEnabled={false}
      rotateEnabled={false}
      pitchEnabled={false}
      onPress={() => onSelect(null)}>
      {pins
        .filter((p) => p.kind !== 'plan')
        .map((p) => (
          <Circle
            key={`fuzz-${p.id}`}
            center={{ latitude: p.geo.lat, longitude: p.geo.lng }}
            radius={FUZZ_RADIUS_M}
            fillColor={p.kind === 'me' ? 'rgba(198,255,61,0.18)' : 'rgba(244,244,238,0.08)'}
            strokeColor={p.kind === 'me' ? swatch.lime : 'rgba(244,244,238,0.45)'}
            strokeWidth={1.5}
            lineDashPattern={[6, 6]}
          />
        ))}
      {pins.map((p) => (
        <Marker
          key={p.id}
          coordinate={{ latitude: p.geo.lat, longitude: p.geo.lng }}
          anchor={{ x: 0.5, y: 0.5 }}
          tracksViewChanges={tracking}
          zIndex={p.id === selectedId ? 10 : p.kind === 'me' ? 5 : 1}
          onPress={(e) => {
            e.stopPropagation();
            onSelect(p.id);
          }}
          accessibilityLabel={p.kind === 'plan' ? p.title : p.kind === 'me' ? 'You' : p.name}>
          <PinView pin={p} selected={p.id === selectedId} />
        </Marker>
      ))}
    </MapView>
  );
}

const styles = StyleSheet.create({
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  vibe: {
    position: 'absolute',
    top: -14,
    right: -6,
    zIndex: 2,
    backgroundColor: swatch.lime,
    borderWidth: 2,
    borderColor: ON_SWATCH,
    borderRadius: 12,
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ rotate: '8deg' }],
  },
  planSq: {
    width: 42,
    height: 42,
    borderRadius: 12,
    borderWidth: 2.5,
    borderColor: ON_SWATCH,
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ rotate: '-8deg' }],
  },
  shadowSq: { position: 'absolute', left: 10, top: 10, width: 42, height: 42, borderRadius: 12, transform: [{ rotate: '-8deg' }] },
  soonDot: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: swatch.pink,
    borderWidth: 2,
    borderColor: ON_SWATCH,
  },
});
