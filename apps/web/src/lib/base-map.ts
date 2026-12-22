import type { StyleSpecification } from 'maplibre-gl';

// An outside service, chosen by the owner on 22 December 2026: free, no key, no guarantee that it stays up.
// It learns which area a reader looks at, never which sites exist. See docs/03-architecture.md, section 9.
export const baseMapUrl = 'https://tiles.openfreemap.org/styles/liberty';

const plain: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'ground', type: 'background', paint: { 'background-color': '#e8eeec' } }],
};

/** The base map with names in the reader's language. Without the service, an empty map that still shows sites. */
export async function baseMap(locale: string): Promise<{ style: StyleSpecification; available: boolean }> {
  try {
    const reply = await fetch(baseMapUrl, { signal: AbortSignal.timeout(10_000) });
    if (!reply.ok) throw new Error(String(reply.status));
    const style = (await reply.json()) as StyleSpecification;
    for (const layer of style.layers)
      if (layer.type === 'symbol' && JSON.stringify(layer.layout?.['text-field'] ?? '').includes('name:latin'))
        layer.layout!['text-field'] = ['coalesce', ['get', `name:${locale}`], ['get', 'name']];
    return { style, available: true };
  } catch {
    return { style: plain, available: false };
  }
}
