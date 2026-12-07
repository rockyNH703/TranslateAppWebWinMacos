# Design spec: Glossa-based

The interface follows the **Glossa – Translation App UI Kit** by DraftScreens
(https://draftscreens.com/templates/glossa/figma). The paid template files were not used. This implementation is a
rebuild from public material only, so it is **Glossa-based, not a pixel copy**. Facts below are labelled:

- **Observed**: stated on the public pages or visible in the public screen previews.
- **Derived**: computed from observed values (for example contrast checks).
- **Design choice**: our extension, because Glossa does not cover it (desktop layouts, dark theme).

Public previews were viewed locally as reference and are **not committed** (they belong to DraftScreens).

## Sources

| Source | Used for |
| --- | --- |
| `templates/glossa/figma.md` (public page) | Colour styles, fonts, radii, spacing, component descriptions |
| 25 public screen previews, 390×844 (`/api/templates/glossa/screens/<slug>.jpg`) | Layout and hierarchy of home, translation, language picker, voice, conversation, history, saved, settings, profile |

## Tokens

| Role | Glossa (observed) | Used here | Note |
| --- | --- | --- | --- |
| background | #fbfbfa | #fbfbfa | |
| surface | #ffffff | #ffffff | cards |
| surface-muted | #f1f1ee | #f1f1ee | chips, tiles |
| text | #15171a | #15171a | also the "ink" card |
| text-muted | #80838a | **#6b6e75** | derived: #80838a is 3.67:1 on the background, below WCAG AA 4.5:1; #6b6e75 is 4.93:1 |
| accent (vermilion) | #ef4a23 | #ef4a23 | marks, dots, toggles, focus ring (3.57:1, fine for non-text) |
| accent text / buttons | (not specified) | **#c4381a** | derived: 5.16:1 as text, white on it 5.35:1 |
| accent-soft | #fde8e1 | #fde8e1 | selected rows |
| border | #ebebe7 | #ebebe7 | hairlines |
| success | #1f9d6b | **#17805a** | derived: #1f9d6b is 3.45:1 on white |

Fonts (observed): **Fraunces** for headings and translated text, **Onest** for UI and source text, **Geist Mono**
for language codes. All three are self-hosted through Fontsource (OFL), so the desktop app works offline.

Shape (observed): 22px cards, 16px tiles and inputs, pills for chips, buttons and the language bar, 40px circular
icon buttons, 56px language bar with a 40px ink swap circle, 44×26 vermilion toggles, 1.6px round line icons
(Lucide at 1.75 stroke), 4px grid, soft card shadow.

Signature (observed): one deep ink card per screen carries the translation, introduced by a small vermilion
corner bracket; translated text set large in Fraunces in warm white; language codes in small mono chips.

## Desktop and web adaptation (design choice)

- **≥1024px**: labelled sidebar (Translate, Conversation, Voice, History, Saved; Settings at the bottom), active
  item as a white pill with a vermilion dot. Translate screen: language bar on top, source card and ink card side
  by side, quick actions and recent translations below.
- **768–1023px**: icon rail with tooltips and shortcut hints.
- **<768px**: Glossa's phone layout: stacked cards and the bottom tab bar with the raised ink microphone.
- Content width caps at 1120px; no layout is stretched from the phone design.

## Dark theme (design choice)

Glossa ships light only. Dark uses the same roles: background #111214, cards #1a1c1f, text #f3f1ec (16.6:1),
muted #9a9da4 (6.9:1), the ink card raised to #22252a so it still reads as the "translation card", vermilion
unchanged (5.06:1 on the dark background).

## Motion

Only where it explains something: the swap icon turns 180°, buttons press slightly, dialogs fade, the record
button pulses while recording. All motion is disabled under `prefers-reduced-motion`.

## Accessibility

WCAG 2.2 AA colours (above), visible focus rings, skip link, landmarks, labelled controls, 40–44px targets, live
regions for translations and recording status, `lang` and `dir` on translated text, full keyboard use (see
Settings > Keyboard shortcuts). Verified with axe-core in the end-to-end tests.

## Not reproduced

Camera, scan, documents, practice, insights, paid plan, sign-in and notifications screens: outside this
project's scope. Placeholder photos from the kit are not used.
