import 'leaflet/dist/leaflet.css';

import L from 'leaflet';
import { useEffect, useRef } from 'react';

import { FUZZ_RADIUS_M } from '@/lib/geo';
import { initials } from '@/lib/format';
import { swatch } from '@/theme/tokens';

import type { GatherMapProps, MapPin } from './types';

/**
 * Web map (Leaflet) on standard OpenStreetMap tiles. The dark look is a CSS filter over the
 * tiles. OSM's public tile servers are for light development use only — production needs a
 * keyed tile provider (MapTiler, Stadia, Mapbox) per the OSM tile usage policy.
 */

const INK = '#0A0A0A';
const PAPER = '#F4F4EE';
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const CSS = `
.gather-dark .leaflet-tile-pane{filter:invert(1) hue-rotate(180deg) grayscale(.55) brightness(.78) contrast(1.15)}
.gather-light .leaflet-tile-pane{filter:grayscale(.35) sepia(.15) contrast(1.05)}
.gather-icon{background:none;border:none}
.gather-pin{position:absolute;left:0;top:0;transform:translate(-50%,-50%);cursor:pointer;transition:transform .18s cubic-bezier(.3,1.6,.5,1)}
.gather-pin.sel{transform:translate(-50%,-50%) scale(1.2);z-index:1000}
.gather-pin:hover{transform:translate(-50%,-50%) scale(1.1)}
@keyframes gather-pulse{0%{transform:scale(.6);opacity:.9}100%{transform:scale(2.2);opacity:0}}
.leaflet-container{background:#111;font-family:SpaceGrotesk_500Medium,system-ui,sans-serif}
.leaflet-control-attribution{font-size:9px;opacity:.7}
`;

function esc(s: string) {
  return s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

function pinHtml(pin: MapPin, selected: boolean) {
  const cls = `gather-pin${selected ? ' sel' : ''}`;
  if (pin.kind === 'plan') {
    return `<div class="${cls}" style="width:44px;height:44px">
      <div style="position:absolute;inset:0;transform:translate(4px,4px) rotate(-8deg);background:${PAPER};border-radius:12px"></div>
      <div style="position:absolute;inset:0;transform:rotate(-8deg);background:${swatch[pin.swatch]};border:2.5px solid ${INK};border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:22px">${pin.emoji}</div>
      ${pin.soon ? `<div style="position:absolute;top:-5px;right:-5px;width:13px;height:13px;border-radius:7px;background:${swatch.pink};border:2px solid ${INK}"></div>` : ''}
    </div>`;
  }
  const me = pin.kind === 'me';
  const face = pin.uri
    ? `<img src="${esc(pin.uri)}" style="width:100%;height:100%;object-fit:cover"/>`
    : `<span style="font-family:ArchivoBlack_400Regular;font-size:${me ? 12 : 15}px;color:${INK}">${me ? 'YOU' : esc(initials(pin.name))}</span>`;
  const pulse = me
    ? `<div style="position:absolute;inset:-4px;border-radius:50%;background:${swatch.lime};animation:gather-pulse 1.8s ease-out infinite"></div>`
    : '';
  const bubble =
    pin.kind === 'person' && pin.vibeEmoji && selected && pin.vibeText
      ? `<div style="position:absolute;bottom:calc(100% + 10px);left:50%;transform:translateX(-50%) rotate(-3deg);white-space:nowrap;background:${swatch.lime};border:2px solid ${INK};border-radius:12px;padding:3px 9px;font-family:SpaceGrotesk_700Bold;font-size:12px;color:${INK};box-shadow:3px 3px 0 ${PAPER}">${pin.vibeEmoji} ${esc(pin.vibeText)}</div>`
      : pin.vibeEmoji
        ? `<div style="position:absolute;top:-12px;right:-10px;width:26px;height:26px;border-radius:11px;background:${swatch.lime};border:2px solid ${INK};display:flex;align-items:center;justify-content:center;font-size:14px;transform:rotate(8deg);z-index:2">${pin.vibeEmoji}</div>`
        : '';
  return `<div class="${cls}" style="width:44px;height:44px">
    ${pulse}
    <div style="position:absolute;inset:0;border-radius:50%;background:${swatch[pin.swatch]};border:${me ? 3.5 : 2.5}px solid ${me ? swatch.lime : INK};overflow:hidden;display:flex;align-items:center;justify-content:center;box-shadow:${me ? 'none' : `3px 3px 0 ${PAPER}`}">${face}</div>
    ${bubble}
  </div>`;
}

export function GatherMap({ pins, selectedId, onSelect, center, focus, dark }: GatherMapProps) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const tiles = useRef<L.TileLayer | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  // Create the map once.
  useEffect(() => {
    if (!el.current || map.current) return;
    if (!document.getElementById('gather-map-css')) {
      const style = document.createElement('style');
      style.id = 'gather-map-css';
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    const m = L.map(el.current, { zoomControl: false, attributionControl: true }).setView([center.lat + 0.03, center.lng - 0.02], 13);
    m.on('click', () => onSelectRef.current(null));
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Swap tiles with the theme.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    tiles.current?.remove();
    tiles.current = L.tileLayer(TILE_URL, { attribution: ATTRIBUTION, maxZoom: 19 }).addTo(m);
    const container = m.getContainer();
    container.classList.toggle('gather-dark', dark);
    container.classList.toggle('gather-light', !dark);
  }, [dark]);

  // Redraw pins.
  useEffect(() => {
    const g = layer.current;
    if (!g) return;
    g.clearLayers();
    for (const p of pins) {
      if (p.kind !== 'plan') {
        L.circle([p.geo.lat, p.geo.lng], {
          radius: FUZZ_RADIUS_M,
          color: p.kind === 'me' ? swatch.lime : dark ? 'rgba(244,244,238,0.5)' : 'rgba(10,10,10,0.45)',
          weight: 1.5,
          dashArray: '6 6',
          fillColor: p.kind === 'me' ? swatch.lime : dark ? PAPER : INK,
          fillOpacity: p.kind === 'me' ? 0.15 : 0.06,
          interactive: false,
        }).addTo(g);
      }
    }
    for (const p of pins) {
      const marker = L.marker([p.geo.lat, p.geo.lng], {
        icon: L.divIcon({ html: pinHtml(p, p.id === selectedId), className: 'gather-icon', iconSize: [0, 0] }),
        zIndexOffset: p.id === selectedId ? 1000 : p.kind === 'me' ? 500 : 0,
        keyboard: true,
        title: p.kind === 'plan' ? p.title : p.kind === 'me' ? 'You' : p.name,
      });
      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        onSelectRef.current(p.id);
      });
      marker.addTo(g);
    }
  }, [pins, selectedId, dark]);

  // Pan on focus.
  useEffect(() => {
    if (!focus || !map.current) return;
    map.current.flyTo([focus.geo.lat - 0.006, focus.geo.lng], Math.max(map.current.getZoom(), 14), { duration: 0.6 });
  }, [focus]);

  // isolation keeps Leaflet's high z-index panes from covering the app's overlays.
  return <div ref={el} style={{ position: 'absolute', inset: 0, zIndex: 0, isolation: 'isolate' }} />;
}
