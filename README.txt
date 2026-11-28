FELT v2 - how the weather feels, logged in one tap
==================================================

WHAT CHANGED FROM v1
- Main tap is now the 7-point absolute feel (-3 Cold ... +3 Hot).
- "Compared with what you expected" (5 buttons) is an optional second tap
  on the panel that appears after you log.
- Pixel art on the activity buttons (Boston terrier, double-decker bus,
  dumbbell, shopping bag). Weather scene and walking sprite on top.
- Optional extras: time outside, lighter/usual/heavier clothing, rain gear.
- Saved places: "Save here" names the spot; later logs within ~150 m are
  labelled automatically. Coordinates stay on the phone.
- Export: one tap shares JSON (restorable backup) + CSV (one column per
  activity). "Export for AI analysis" makes a text file with a study
  description, caveats, column dictionary and a compact CSV to paste into an LLM.
- Fortnightly backup nudge.

v2.1 FIX (Met Éireann): Phoenix Park reports no wind, so wind now comes from the
next-nearest station (Dublin Airport) and is labelled. Setup has a
"Test Met Éireann now" button. Cache is felt-shell-v4. Stats has a Model vs station card; the header shows station wind (marked *) when available. Raw station records are
kept in each log (JSON backup) in case the parsing needs revisiting.

FILES (17 + this README) - upload ALL, flat, no folders
index.html style.css app.js logic.js art.js sprites.js sw.js
manifest.webmanifest icon-192.png icon-512.png apple-touch-icon.png
mythos.png beasts.png ps2p.woff2 vt323.woff2
OFL-PressStart2P.txt OFL-VT323.txt

FIRST INSTALL (iPhone, github.com in Safari)
1. Create a new public repo (e.g. "felt"). Add file > Upload files.
2. Unzip first (Files app), select all the files, upload, Commit.
3. Settings > Pages > Deploy from branch > main / root. Wait ~1 min.
4. Open https://<you>.github.io/felt/ in Safari > Share > Add to Home Screen.
5. Allow location when asked.

UPDATING FROM v1
Upload the new files over the old ones (same names replace; new ones add).
Then fully close the app (swipe away) and reopen it twice. The service
worker cache is now "felt-shell-v2"; if it still looks old, delete the
Home Screen icon and re-add it. Your logs are kept (IndexedDB) unless you
delete the app - so back up first (Setup > Back up).

BACKUP / RESTORE
- Setup > "Back up (JSON + CSV)": save both to Files/iCloud.
- Restore from backup (JSON) merges by log id; it will not duplicate.
- CSV cannot be restored. It is for R/Excel.

KNOWN LIMITS (be honest with yourself about these)
- Weather is model data from Open-Meteo, not a reading at your feet.
- Met Éireann station readings are best effort; if the browser blocks them
  the app simply omits them.
- You log when you choose to, so the data is not a random sample.
- Many conditions are tested at once in Stats; treat single "hits" with
  caution. Nothing is formal until ~50+ logs across many different days.
- iOS can clear web storage. Back up regularly.

Fonts: Press Start 2P and VT323 (SIL OFL, licences included). Pixel art is
original; sprites sheets are the ones you supplied.
