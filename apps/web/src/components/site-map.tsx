'use client';

import 'maplibre-gl/dist/maplibre-gl.css';
import type { GeoJSONSource, Map } from 'maplibre-gl';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { baseMap } from '@/lib/base-map';
import { type CountryCode, countryBounds } from '@/lib/country-bounds';
import { boundsOf, type Position, type Shape } from '@/lib/site-rules';

export type MapSite = { name: string; restricted: boolean; shape: Shape };

const colour = ['case', ['get', 'restricted'], '#ae2440', '#0a6b68'] as never;

/** Shows sites on a map. With onPick, a press on the map gives the place pressed. */
export function SiteMap({ sites, country, corners = [], onPick }: { sites: MapSite[]; country: CountryCode; corners?: Position[]; onPick?: (at: Position) => void }) {
  const t = useTranslations('sites.map');
  const locale = useLocale();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<Map>(null);
  const fitted = useRef(false);
  const [state, setState] = useState<'loading' | 'ready' | 'plain' | 'failed'>('loading');
  const pick = useEffectEvent((at: Position) => onPick?.(at));

  useEffect(() => {
    let gone = false;
    let made: Map | undefined;
    (async () => {
      const [library, { style, available }] = await Promise.all([import('maplibre-gl'), baseMap(locale)]);
      if (gone || !box.current) return;
      library.setWorkerUrl(new URL('maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url).href);
      made = new library.Map({ container: box.current, style, bounds: countryBounds[country], dragRotate: false, pitchWithRotate: false });
      made.touchZoomRotate.disableRotation();
      made.addControl(new library.NavigationControl({ showCompass: false }));
      made.on('style.load', () => {
        if (gone || !made) return;
        made.addSource('sites', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        const area = ['==', ['geometry-type'], 'Polygon'] as never;
        const point = ['==', ['geometry-type'], 'Point'] as never;
        made.addLayer({ id: 'site-area', type: 'fill', source: 'sites', filter: area, paint: { 'fill-color': colour, 'fill-opacity': 0.25 } });
        made.addLayer({ id: 'site-edge', type: 'line', source: 'sites', filter: area, paint: { 'line-color': colour, 'line-width': 2 } });
        made.addLayer({
          id: 'site-point', type: 'circle', source: 'sites', filter: point,
          paint: { 'circle-color': colour, 'circle-radius': ['case', ['get', 'corner'], 5, 8], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 },
        });
        made.addLayer({
          id: 'site-name', type: 'symbol', source: 'sites',
          layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 14, 'text-anchor': 'top', 'text-offset': [0, 0.8] },
          paint: { 'text-color': '#10302a', 'text-halo-color': '#ffffff', 'text-halo-width': 2 },
        });
        map.current = made;
        setState(available ? 'ready' : 'plain');
      });
      made.on('click', ({ lngLat }) => {
        const { lng, lat } = lngLat.wrap();
        pick([Number(lng.toFixed(6)), Number(lat.toFixed(6))]);
      });
    })().catch(() => !gone && setState('failed'));
    return () => {
      gone = true;
      map.current = null;
      fitted.current = false;
      made?.remove();
    };
  }, [locale, country]);

  useEffect(() => {
    if (!map.current || state === 'loading' || state === 'failed') return;
    const features = [
      ...sites.map(({ name, restricted, shape }) => ({ properties: { name, restricted, corner: false }, geometry: shape })),
      ...corners.map((at) => ({ properties: { restricted: false, corner: true }, geometry: { type: 'Point' as const, coordinates: at } })),
    ].map((feature) => ({ type: 'Feature' as const, ...feature }));
    map.current.getSource<GeoJSONSource>('sites')?.setData({ type: 'FeatureCollection', features });

    // Moves only to bring something into view, never away from where someone is drawing.
    const bounds = boundsOf(features.map(({ geometry }) => geometry as Shape));
    if (!bounds) return;
    const view = map.current.getBounds();
    const inView = view.contains([bounds[0], bounds[1]]) && view.contains([bounds[2], bounds[3]]);
    if (!fitted.current || !inView) map.current.fitBounds(bounds, { padding: 50, maxZoom: 13, animate: false });
    fitted.current = true;
  }, [sites, corners, state]);

  return (
    <div>
      <div
        ref={box}
        role="region"
        aria-label={t('label')}
        data-state={state}
        className="h-80 w-full overflow-hidden rounded-lg border border-line text-[#10302a] sm:h-96"
      />
      {(state === 'plain' || state === 'failed') && (
        <p role="note" className="mt-2 notice">
          {t(state)}
        </p>
      )}
    </div>
  );
}
