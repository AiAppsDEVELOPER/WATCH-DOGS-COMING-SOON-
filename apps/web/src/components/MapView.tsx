// Map of GPS footprints, scans and the property boundary (OpenStreetMap tiles, no API key needed).
import type { Geofence } from '@awd/shared';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';

export interface MapPoint {
  lat: number;
  lng: number;
  label: string;
  kind: 'track' | 'scan' | 'alert';
}

const COLORS = { track: '#8A9199', scan: '#22C55E', alert: '#C8102E' };

export function MapView({ points, fence, height = 360 }: { points: MapPoint[]; fence?: Geofence; height?: number }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!el.current || map.current) return;
    map.current = L.map(el.current, { zoomControl: true, attributionControl: true }).setView([26.64, -80.2], 15);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => {
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    const bounds: L.LatLngExpression[] = [];
    if (fence?.type === 'circle') {
      L.circle([fence.lat, fence.lng], { radius: fence.radiusM, color: '#C8102E', weight: 2, fillOpacity: 0.05 }).addTo(g);
      bounds.push([fence.lat, fence.lng]);
    } else if (fence?.type === 'polygon') {
      L.polygon(fence.points.map((p) => [p.lat, p.lng] as L.LatLngTuple), { color: '#C8102E', weight: 2, fillOpacity: 0.05 }).addTo(g);
      fence.points.forEach((p) => bounds.push([p.lat, p.lng]));
    }
    const track = points.filter((p) => p.kind === 'track');
    if (track.length > 1) L.polyline(track.map((p) => [p.lat, p.lng] as L.LatLngTuple), { color: '#8A9199', weight: 2, dashArray: '4 6' }).addTo(g);
    for (const p of points) {
      L.circleMarker([p.lat, p.lng], { radius: p.kind === 'track' ? 4 : 7, color: COLORS[p.kind], fillColor: COLORS[p.kind], fillOpacity: 0.9, weight: 1 })
        .bindPopup(p.label)
        .addTo(g);
      bounds.push([p.lat, p.lng]);
    }
    if (bounds.length) m.fitBounds(L.latLngBounds(bounds as L.LatLngTuple[]), { padding: [24, 24], maxZoom: 18 });
  }, [points, fence]);

  return <div ref={el} style={{ height }} className="z-0 overflow-hidden rounded-md border border-ink-700" />;
}
