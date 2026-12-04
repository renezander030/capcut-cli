# Platform safe zones

`capcut lint project --safe-platform instagram-reels-ads` audits text, sticker and overlay-video anchor points on a 9:16 canvas. The first video track is treated as the background. Every audit result includes an informational notice that it checks anchors only, including passing JSON and human output. The audit reports warnings and never moves content. An anchor inside the zone does not establish that the full title, logo, rotated asset or animated path fits: inspect the rendered creative before use.

Supported placements use 14% top, 35% bottom and 6% side margins, following the placement-specific Meta Ads Guide (accessed 2026-12-04):

- [Instagram Reels ads](https://business-auth.facebook.com/business/ads-guide/update/video/instagram-reels)
- [Facebook Reels ads](https://business-auth.facebook.com/business/ads-guide/update/video/facebook-facebook-reels)
- [Instagram Stories ads](https://business-auth.facebook.com/business/ads-guide/update/video/instagram-story)

These are approximate ad recommendations. They do not promise organic-post safety or cover TikTok or Shorts. A 1080 x 1920 canvas has a recommended pixel rectangle from (64.8, 268.8) to (1015.2, 1248), measured from the top left. In CapCut's center-relative coordinates this is x -0.88 to 0.88 and y -0.30 to 0.72 (positive up). `--safe-area` remains the separate symmetric caption check; pass `--safe-area 0` to disable it.
