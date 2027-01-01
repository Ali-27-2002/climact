# 09 · How CLIMACT looks

Changed by the owner's wish on 1 January 2027: the first look was cold.

**Where it comes from.** The marshes of southern Iraq: reeds, water, the reed hall (mudhif), the weave of reed mats. The picture on the first page and the mark are drawn for CLIMACT in `apps/web/src/components/art.tsx`.

| What | Rule |
|---|---|
| Colours | Only from `apps/web/src/app/globals.css`, each for light and dark. The phone repeats them in `apps/mobile/src/ui.tsx` |
| Gold (`sun`) | For what is open now, and for the one most important button on a dark area. Never for small text on a light one |
| Blue (`rain`), orange (`heat`) | For climate values only, so that they always mean the same |
| Pomegranate (`alarm`) | Something is wrong or late. Always with words, never as colour alone |
| Reem Kufi | Large titles and large figures. It is a Kufic face, named after Kufa, and hard to read when small |
| IBM Plex Sans Arabic | Everything else |
| Dark head with the woven edge | On every page, and the only ornament there |

Contrast is checked by the browser tests in both settings; the two chart colours were also checked for colour-blind readers.

Both typefaces are under the SIL Open Font License.
