import { useCallback, useEffect, useState } from 'react';
import { TextInput, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { INTEREST_TREE } from '@/data/seed';
import { api } from '@/lib/api';
import { space, useTheme } from '@/theme';
import type { InterestTag, PlaceFavorite } from '@/types/models';
import { Sheet } from '@/ui/overlays';
import { Button, Chip, PressableScale, Row, Txt } from '@/ui/primitives';

type TreeBranch = {
  parent: InterestTag;
  children: InterestTag[];
};

type SearchResult = {
  matches: InterestTag[];
  suggestions: InterestTag[];
  canCreate: boolean;
  createPreview: string;
};

type Props = {
  selectedIds: string[];
  selectedLabels: string[];
  placeIds: string[];
  places: PlaceFavorite[];
  max?: number;
  onChange: (next: {
    interestIds: string[];
    labels: string[];
    placeIds: string[];
    places: PlaceFavorite[];
  }) => void;
};

export function InterestPicker({
  selectedIds,
  selectedLabels,
  placeIds,
  places,
  max = 10,
  onChange,
}: Props) {
  const { c } = useTheme();
  const [tree, setTree] = useState<TreeBranch[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [search, setSearch] = useState<SearchResult | null>(null);
  const [placeSheet, setPlaceSheet] = useState(false);
  const [placeQ, setPlaceQ] = useState('');
  const [nearby, setNearby] = useState<PlaceFavorite[]>([]);
  const [placeSuggest, setPlaceSuggest] = useState<PlaceFavorite[]>([]);
  const [placeCreate, setPlaceCreate] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const remote = await api<TreeBranch[]>('/interests/tree');
        if (!cancelled && remote.length) setTree(remote);
      } catch {
        if (!cancelled) {
          setTree(
            INTEREST_TREE.map((b, i) => ({
              parent: {
                id: `local-p-${i}`,
                name: b.name,
                kind: 'parent' as const,
                parentId: null,
              },
              children: b.subs.map((s, j) => ({
                id: `local-s-${i}-${j}`,
                name: s,
                kind: 'sub' as const,
                parentId: `local-p-${i}`,
              })),
            })),
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!q.trim()) {
      setSearch(null);
      return;
    }
    const t = setTimeout(async () => {
      try {
        const res = await api<SearchResult>(`/interests?q=${encodeURIComponent(q.trim())}`);
        setSearch(res);
      } catch {
        setSearch(null);
      }
    }, 220);
    return () => clearTimeout(t);
  }, [q]);

  const emit = useCallback(
    (ids: string[], labels: string[], nextPlaceIds = placeIds, nextPlaces = places) => {
      onChange({
        interestIds: ids,
        labels,
        placeIds: nextPlaceIds,
        places: nextPlaces,
      });
    },
    [onChange, placeIds, places],
  );

  const toggleTag = async (tag: InterestTag) => {
    const idx = selectedIds.indexOf(tag.id);
    if (idx >= 0) {
      emit(
        selectedIds.filter((id) => id !== tag.id),
        selectedLabels.filter((_, i) => selectedIds[i] !== tag.id),
      );
      return;
    }
    if (selectedIds.length >= max) return;
    // Resolve local fallback ids through create-or-resolve when possible.
    let resolved = tag;
    if (tag.id.startsWith('local-')) {
      try {
        resolved = await api<InterestTag>('/interests', {
          method: 'POST',
          json: {
            name: tag.name,
            parentId: tag.parentId?.startsWith('local-') ? undefined : tag.parentId,
            kind: tag.kind,
          },
        });
      } catch {
        /* keep local id for offline draft */
      }
    }
    if (selectedIds.includes(resolved.id)) return;
    emit([...selectedIds, resolved.id], [...selectedLabels, resolved.name]);
  };

  const createFromQuery = async (name: string, parentId?: string) => {
    try {
      const tag = await api<InterestTag>('/interests', {
        method: 'POST',
        json: { name, parentId, kind: parentId ? 'sub' : 'parent' },
      });
      if (!selectedIds.includes(tag.id) && selectedIds.length < max) {
        emit([...selectedIds, tag.id], [...selectedLabels, tag.name]);
      }
      setQ('');
      setSearch(null);
    } catch {
      /* ignore */
    }
  };

  const openPlaces = async () => {
    setPlaceSheet(true);
    try {
      const list = await api<PlaceFavorite[]>('/places/nearby?radiusKm=8');
      setNearby(list.map((p) => ({ id: p.id, name: p.name, area: p.area })));
    } catch {
      setNearby([]);
    }
  };

  useEffect(() => {
    if (!placeSheet) return;
    if (!placeQ.trim()) {
      setPlaceSuggest([]);
      setPlaceCreate('');
      return;
    }
    const t = setTimeout(async () => {
      try {
        const res = await api<{
          matches: PlaceFavorite[];
          suggestions: PlaceFavorite[];
          canCreate: boolean;
          createPreview: string;
        }>(`/places?q=${encodeURIComponent(placeQ.trim())}`);
        setPlaceSuggest([...(res.matches ?? []), ...(res.suggestions ?? [])]);
        setPlaceCreate(res.canCreate ? res.createPreview : '');
      } catch {
        setPlaceSuggest([]);
        setPlaceCreate(placeQ.trim());
      }
    }, 220);
    return () => clearTimeout(t);
  }, [placeQ, placeSheet]);

  const togglePlace = (p: PlaceFavorite) => {
    if (placeIds.includes(p.id)) {
      emit(
        selectedIds,
        selectedLabels,
        placeIds.filter((id) => id !== p.id),
        places.filter((x) => x.id !== p.id),
      );
      return;
    }
    emit(selectedIds, selectedLabels, [...placeIds, p.id], [...places, p]);
  };

  const createPlace = async (name: string) => {
    try {
      const p = await api<PlaceFavorite>('/places', {
        method: 'POST',
        json: { name },
      });
      if (!placeIds.includes(p.id)) {
        emit(selectedIds, selectedLabels, [...placeIds, p.id], [...places, { id: p.id, name: p.name, area: p.area }]);
      }
      setPlaceQ('');
      setPlaceCreate('');
    } catch {
      /* ignore */
    }
  };

  const foodSelected = selectedLabels.some((l) => {
    const low = l.toLowerCase();
    return low === 'food' || INTEREST_TREE.find((b) => b.name === 'Food')?.subs.some((s) => s.toLowerCase() === low);
  });

  return (
    <View style={{ gap: space.md }}>
      <TextInput
        value={q}
        onChangeText={setQ}
        placeholder="Search or add an interest"
        placeholderTextColor={c.textFaint}
        style={{
          borderWidth: 2,
          borderColor: c.ink,
          borderRadius: 14,
          paddingHorizontal: space.md,
          paddingVertical: 12,
          fontSize: 16,
          color: c.text,
          backgroundColor: c.surface,
        }}
      />

      {search ? (
        <View style={{ gap: space.sm }}>
          {search.matches.slice(0, 8).map((m) => (
            <Chip
              key={m.id}
              label={m.name}
              selected={selectedIds.includes(m.id)}
              onPress={() => toggleTag(m)}
            />
          ))}
          {search.suggestions.length ? (
            <View style={{ gap: space.xs }}>
              <Txt v="caption" color="textMuted">
                Did you mean…
              </Txt>
              <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
                {search.suggestions.map((s) => (
                  <Chip key={s.id} label={s.name} onPress={() => toggleTag(s)} />
                ))}
              </Row>
            </View>
          ) : null}
          {search.canCreate ? (
            <PressableScale
              onPress={() =>
                createFromQuery(
                  search.createPreview,
                  expanded && !expanded.startsWith('local-') ? expanded : undefined,
                )
              }>
              <Txt v="label" color="primaryText">
                Add “{search.createPreview}”
                {expanded ? ' as sub' : ''}
              </Txt>
            </PressableScale>
          ) : null}
        </View>
      ) : null}

      <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
        {selectedLabels.map((label, i) => (
          <Chip
            key={`${selectedIds[i] ?? label}-${i}`}
            label={label}
            selected
            onPress={() => {
              emit(
                selectedIds.filter((_, j) => j !== i),
                selectedLabels.filter((_, j) => j !== i),
              );
            }}
          />
        ))}
      </Row>

      {tree.map((branch, idx) => {
        const open = expanded === branch.parent.id;
        const parentSelected = selectedIds.includes(branch.parent.id) || selectedLabels.includes(branch.parent.name);
        return (
          <Animated.View key={branch.parent.id} entering={FadeIn.delay(idx * 20)} style={{ gap: space.sm }}>
            <Row gap={space.sm} style={{ flexWrap: 'wrap', alignItems: 'center' }}>
              <Chip
                label={branch.parent.name}
                selected={parentSelected}
                onPress={() => toggleTag(branch.parent)}
              />
              <PressableScale onPress={() => setExpanded(open ? null : branch.parent.id)}>
                <Txt v="caption" color="textMuted">
                  {open ? 'Hide' : `${branch.children.length} subs`}
                </Txt>
              </PressableScale>
            </Row>
            {open ? (
              <Row gap={space.sm} style={{ flexWrap: 'wrap', paddingLeft: space.sm }}>
                {branch.children.map((ch) => (
                  <Chip
                    key={ch.id}
                    label={ch.name}
                    size="sm"
                    selected={selectedIds.includes(ch.id) || selectedLabels.includes(ch.name)}
                    onPress={() => toggleTag(ch)}
                  />
                ))}
                <Txt v="caption" color="textFaint">
                  Type above to add a new sub under {branch.parent.name}
                </Txt>
              </Row>
            ) : null}
          </Animated.View>
        );
      })}

      {foodSelected || placeIds.length ? (
        <View style={{ gap: space.sm }}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <Txt v="tag" color="textMuted" upper>
              Favorite places · {placeIds.length}
            </Txt>
            <PressableScale onPress={openPlaces}>
              <Txt v="label" color="primaryText">
                Nearby restaurants
              </Txt>
            </PressableScale>
          </Row>
          <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
            {places.map((p) => (
              <Chip key={p.id} label={p.name} size="sm" selected onPress={() => togglePlace(p)} />
            ))}
          </Row>
        </View>
      ) : null}

      <Sheet visible={placeSheet} onClose={() => setPlaceSheet(false)} title="Favorite places">
        <View style={{ gap: space.md, paddingBottom: space.xl }}>
          <TextInput
            value={placeQ}
            onChangeText={setPlaceQ}
            placeholder="Search or add a place"
            placeholderTextColor={c.textFaint}
            style={{
              borderWidth: 2,
              borderColor: c.ink,
              borderRadius: 14,
              paddingHorizontal: space.md,
              paddingVertical: 12,
              fontSize: 16,
              color: c.text,
              backgroundColor: c.surface,
            }}
          />
          {placeSuggest.length || placeCreate ? (
            <View style={{ gap: space.sm }}>
              {placeSuggest.slice(0, 10).map((p) => (
                <Chip
                  key={p.id}
                  label={p.area ? `${p.name} · ${p.area}` : p.name}
                  selected={placeIds.includes(p.id)}
                  onPress={() => togglePlace(p)}
                />
              ))}
              {placeCreate ? (
                <PressableScale onPress={() => createPlace(placeCreate)}>
                  <Txt v="label" color="primaryText">
                    Add “{placeCreate}”
                  </Txt>
                </PressableScale>
              ) : null}
            </View>
          ) : (
            <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
              {nearby.map((p) => (
                <Chip
                  key={p.id}
                  label={p.area ? `${p.name} · ${p.area}` : p.name}
                  selected={placeIds.includes(p.id)}
                  onPress={() => togglePlace(p)}
                />
              ))}
            </Row>
          )}
          <Button title="Done" onPress={() => setPlaceSheet(false)} />
        </View>
      </Sheet>
    </View>
  );
}
