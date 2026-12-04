# Couch Tater for Tesla

The web version of Couch Tater for the Tesla browser: Plex, Stremio (with your add-ons and
Real-Debrid) and Audiobookshelf, in the Couch Cinema design.

Open **https://thisgeekrh.github.io/couchtater-web/** in the car and tap the star to save it.

## How it plays everything

- **Plex**: Plex converts each video on the fly to an HLS stream of H.264 video and AAC audio,
  the same way Plex's own web player does, so MKV, HEVC, Dolby and DTS files all play.
- **Stremio**: Torrentio's Real-Debrid links are turned into Real-Debrid's own converted HLS
  stream (also H.264 + AAC). Other links play as-is when the browser can handle them.
- **Audiobookshelf**: books play across all their files as one, keep playing while you drive,
  and work with the steering-wheel buttons.

Video is for passengers and plays while parked; Tesla pauses browser video in Drive, and this
app leaves that alone. Sign-ins stay in the car's browser.

## Develop

```bash
npm install
npm run dev      # http://localhost:5173/couchtater-web/
npm run build
```

Every push to `main` publishes to GitHub Pages (see `.github/workflows/pages.yml`).

## Real-Debrid helper (needed for Real-Debrid in the car)

Real-Debrid's API doesn't accept requests from web pages, so the car's browser can't reach it
directly. The app uses Couch Tater's own helper by default. To run your own instead, set up a
tiny free Cloudflare Worker and put its address in Settings:

1. Sign in at dash.cloudflare.com (free account) › Workers & Pages › Create › Worker.
2. Name it (for example `couchtater-rd`), click Deploy, then Edit code.
3. Replace the code with `helper/realdebrid-worker.js` from this repo and Deploy.
4. Optional: under Settings › Variables add `ALLOWED_ORIGIN` = `https://thisgeekrh.github.io`.
5. In the web app: Settings › Stremio › Real-Debrid helper address, paste the Worker's
   address (like `https://couchtater-rd.yourname.workers.dev`) and Save.

The worker only talks to Real-Debrid and keeps nothing.
