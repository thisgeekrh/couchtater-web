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
