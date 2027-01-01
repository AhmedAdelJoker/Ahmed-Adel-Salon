# Page Override — Public Site (`public-site/`)

> Overrides `MASTER.md` for the public booking/marketing site only. ERP rules are unaffected.

## Direction (verified against DESIGN.md §2)

Documented direction: **light default, editorial, serif typography, marketing-focused.**
Current implementation gap: `src/styles/index.css` uses Cairo/Tajawal (sans) for `--font-display` — no serif in the live stack yet. Decide explicitly when touching typography.

## Typography recommendation

| Role | Arabic | Latin | Notes |
| --- | --- | --- | --- |
| Display/editorial | Amiri (serif) or keep Alexandria (heavy weights) | Playfair Display | ui-ux-pro-max pairing "Playfair Display / Inter" — elegant, luxury, editorial |
| Body/UI | Cairo (current) | Inter | Keep current `--font-arabic` stack |

If adopting a serif: load via Google Fonts, keep `font-display: swap`, and respect RTL line-height ≥1.6 for Arabic headings.

## Style

- **Soft UI Evolution** (verified fit): evolved soft UI, subtle depth, improved shadows, accessibility-focused. Light + dark supported.
- Effects: softer-than-flat shadows, modern 200–300ms transitions, visible focus, measured contrast targets.
- **Avoid:** bright neon colors, harsh animations.

## Landing pattern (Hero + Testimonials + CTA)

Conversion rule: **social proof before CTA.**

1. Hero (sticky CTA)
2. Problem statement
3. Solution overview
4. Testimonials carousel — verified testimonials with photo, name, role; previous/next + pause controls; keyboard operable; stop rotation on focus/hover/reduced-motion; announce slide position
5. CTA (post-testimonials)

## Page-specific spacing

- Density: `spacious` feel — 24–96px section rhythm (MASTER §5).
- Long-form text measure: cap paragraph width (~65ch), no edge-to-edge paragraphs.

## Checklist additions (on top of MASTER §12)

- [ ] Carousel has pause/stop and stops on focus/hover/reduced-motion
- [ ] Testimonial slides reachable without dragging (buttons + keyboard)
- [ ] Booking CTA visible without scrolling on 375px (sticky header CTA allowed)
