# 09 · Name and look

Both chosen by the owner on 1 January 2027. Until then the project was called CLIMACT, which is the name of a Belgian climate consultancy.

**The name.** Raqim (رقيم) is the Arabic word for a clay tablet with writing pressed into it, the way people in ancient Iraq kept their accounts. It sounds like *raqam* (رقم), a number. The motto: «لكل رقم رقيم», "Every figure keeps its record". In Arabic the name is masculine. Other products carry the name too, such as a health record system in Saudi Arabia; trademarks and domain names were not checked.

**The look.** Clay, reed, palm and water. The picture on the first page shows a figure in a report and the line that leads back to its mark on the tablet. The marks are ornament: not real cuneiform, and they say nothing. Picture and mark are drawn for Raqim in `apps/web/src/components/art.tsx`.

| What | Rule |
|---|---|
| Colours | Only from `apps/web/src/app/globals.css`, each for light and dark. The phone repeats them in `apps/mobile/src/ui.tsx` |
| Gold (`sun`) | For what is open now, and for the one most important button on a dark area. Never for small text on a light one |
| Blue (`rain`), orange (`heat`) | For climate values only, so that they always mean the same |
| Pomegranate (`alarm`) | Something is wrong or late. Always with words, never as colour alone, and never as decoration |
| Clay (`clay`) | Decoration that needs a colour of its own |
| Reem Kufi | Large titles and large figures. It is a Kufic face, named after Kufa, and hard to read when small |
| IBM Plex Sans Arabic | Everything else |
| Dark head with its row of reed presses | On every page, and the only ornament there |

Contrast is checked by the browser tests in both settings; the two chart colours were also checked for colour-blind readers.

Both typefaces are under the SIL Open Font License.
