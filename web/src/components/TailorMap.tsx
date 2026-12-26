import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef } from 'react'
import { cn } from '../lib/cn'

/**
 * Leaflet (BSD-2) map with OpenStreetMap tiles. Tiles from tile.openstreetmap.org are fine for
 * development and testing; a launch needs a tile provider or our own tiles (OSM tile policy).
 *
 * - `markers`: tailors (a numbered pin each); clicking one calls `onSelect`.
 * - `pick`: a draggable pin for a shop's own position; moving it (or tapping the map) calls `onPick`.
 */
export type MapMarker = { id: string; lat: number; lng: number; label: string; n?: number; dim?: boolean }

const pin = (html: string, cls: string) => L.divIcon({ html, className: cls, iconSize: [36, 44], iconAnchor: [18, 42] })
const PIN_SVG = (fill: string, text: string) =>
  `<svg viewBox="0 0 36 44" width="36" height="44" aria-hidden="true"><path d="M18 43C18 43 33 27 33 16A15 15 0 1 0 3 16C3 27 18 43 18 43Z" fill="${fill}" stroke="#16120f" stroke-width="2"/>` +
  `<text x="18" y="21" text-anchor="middle" font-family="system-ui" font-weight="800" font-size="13" fill="#16120f">${text}</text></svg>`

// Production: a tile provider with a commercial plan, e.g. MapTiler:
//   VITE_TILE_URL=https://api.maptiler.com/maps/streets-v2/256/{z}/{x}/{y}.png?key=YOUR_KEY
//   VITE_TILE_ATTRIBUTION=<a href="https://www.maptiler.com/copyright/">&copy; MapTiler</a> <a href="https://www.openstreetmap.org/copyright">&copy; OpenStreetMap contributors</a>
// Development falls back to tile.openstreetmap.org (fine for development, not for an app in production).
const OSM_CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
const TILE_URL: string = import.meta.env.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const TILE_ATTRIBUTION: string = import.meta.env.VITE_TILE_ATTRIBUTION || OSM_CREDIT

export function TailorMap({ center, zoom = 13, markers = [], selected, onSelect, pick, onPick, you, className }: {
  center: [number, number]; zoom?: number; markers?: MapMarker[]; selected?: string | null; onSelect?: (id: string) => void
  pick?: [number, number] | null; onPick?: (lat: number, lng: number) => void; you?: [number, number] | null; className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layer = useRef<L.LayerGroup | null>(null)
  const pickMarker = useRef<L.Marker | null>(null)
  const onPickRef = useRef(onPick)
  const onSelectRef = useRef(onSelect)
  onPickRef.current = onPick
  onSelectRef.current = onSelect

  useEffect(() => {
    if (!box.current || map.current) return
    const m = L.map(box.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: false }).setView(center, zoom)
    L.tileLayer(TILE_URL, {
      maxZoom: 19, attribution: TILE_ATTRIBUTION,
    }).addTo(m)
    m.on('click', (e: L.LeafletMouseEvent) => onPickRef.current?.(e.latlng.lat, e.latlng.lng))
    layer.current = L.layerGroup().addTo(m)
    map.current = m
    // the box may be laid out after mount (animations): fix the size once it settles
    const t = window.setTimeout(() => m.invalidateSize(), 350)
    return () => { window.clearTimeout(t); m.remove(); map.current = null }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { map.current?.setView(center, map.current.getZoom() || zoom) }, [center[0], center[1]]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const g = layer.current
    if (!g) return
    g.clearLayers()
    if (you) L.circleMarker(you, { radius: 8, color: '#16120f', weight: 3, fillColor: '#0f6e6a', fillOpacity: 1 }).bindTooltip('You').addTo(g)
    for (const mk of markers) {
      const on = mk.id === selected
      const icon = pin(PIN_SVG(on ? '#f0a830' : mk.dim ? '#d9cfc2' : '#ffffff', mk.n != null ? String(mk.n) : ''), cn('fv-pin', on && 'fv-pin-on'))
      L.marker([mk.lat, mk.lng], { icon, title: mk.label, alt: mk.label, keyboard: true, zIndexOffset: on ? 1000 : 0 })
        .on('click', () => onSelectRef.current?.(mk.id)).addTo(g)
    }
  }, [markers, selected, you])

  useEffect(() => {
    const m = map.current
    if (!m) return
    if (!pick) { pickMarker.current?.remove(); pickMarker.current = null; return }
    if (!pickMarker.current) {
      pickMarker.current = L.marker(pick, { draggable: true, icon: pin(PIN_SVG('#d2492a', '✂'), 'fv-pin fv-pin-on'), title: 'Your shop', alt: 'Your shop' })
        .on('dragend', (e) => { const p = (e.target as L.Marker).getLatLng(); onPickRef.current?.(p.lat, p.lng) }).addTo(m)
    } else pickMarker.current.setLatLng(pick)
  }, [pick?.[0], pick?.[1]]) // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={box} className={cn('relative z-0 overflow-hidden rounded-[28px] bg-sand', className)} data-testid="tailor-map" />
}
