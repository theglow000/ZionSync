# Song Identity + Permanent Line IDs — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every song pick refers to exactly one Song Database song by id and is attached to a
permanent order-of-worship line id, so free text can no longer corrupt songs or history and a
pick can never land on the wrong line.

**Architecture:** Pure libraries first (title cleanup + identity keys, search, line-id
assignment), then server stores that are the only writers of songs, picks and orders
(`songStore`, `pickStore`), each multi-collection write in one Mongo transaction. The browser
searches a slim song catalog served once per page. One conversion script (back up → dry run in a
local replica set → keeper list → apply → verify) converts songs, picks, lines and history
together, and pre-loads the three hymnals.

**Tech Stack:** Next.js 16 app router, React, MongoDB driver 6 (Atlas), Jest + Testing Library,
`mongodb-memory-server` (new dev dependency) for real-Mongo tests, `jiti` for scripts.

**Specs (read both):**

- `docs/superpowers/specs/2026-11-22-song-identity-design.md` (whole spec)
- `docs/superpowers/specs/2026-10-16-zionsync-reliability-design.md` § 2 only (permanent line IDs)

## Global Constraints

- Pushing `main` deploys to production. Work on local branch `song-identity`; never push. The keeper approves the one push (Task 18) and every live-database write.
- Never bypass the pre-commit hook (lint on staged files + full jest suite). Touching a file means clearing its lint findings.
- Live DB scripts run as `node --env-file=.env.local node_modules/.bin/jiti scripts/<x>.js`; read-only unless `--apply`. Never print the URI.
- Atlas is slow (~30-80 KB/s): no request reads a whole collection except `/api/songs/catalog` (projected, CDN-cached). Song routes keep `export const maxDuration = 60`.
- The repo is **PUBLIC**: real church data (names, notes) never goes into the repo. Real-data fixtures live in `~/zionsync-fixtures/` and are found via env `ZIONSYNC_FIXTURE`.
- Keep `M/D/YY` service identifiers.
- Main hymnals, exactly: `cranberry` = "Cranberry" = hymnary `ELW2006`; `green` = "Green" = `LBoW1978`; `blue` = "Blue" = `WOV`. Pre-load hymn ranges only: ELW **239–893**, LBW **1–569**, WOV **626–802** (WOV 601–625 is service music, checked 2026-11-22; ELW 151–238 is service music). Hymnary pages: `https://hymnary.org/hymnal/<CODE>?page=N`, **5-second delay** between requests.
- Title key = lowercase letters and digits only (`titleKey("Shine, Jesus, Shine!") === "shinejesusshine"`).
- Keeper decision 2026-11-22 (amends spec "The work" 3, which said links are read-only on a pick): **links stay editable on the worship card and save to the song record**, not the pick. Title, number and hymnal are locked on the pick.
- Rotation Status badges and their code are removed (keeper, 2026-11-22).

## Data shapes (the contract every task uses)

```js
// songs
{ _id, title, titleKey, identity: string[],   // unique multikey index on identity
  type: "hymn" | "contemporary",
  hymnal?: "cranberry" | "green" | "blue" | "<Other Hymnal Name>", number?: "779", tune?: "NEW BRITAIN",
  author?, hymnaryLink?, songSelectLink?, youtubeLink?, notes, songOrder, seasonalTags,
  usageCount, source?: "ELW2006" | "LBoW1978" | "WOV", created, lastUpdated }
// service_songs  (picks are the single source of truth; legacy `selections` left untouched, never read)
{ date, picks: { [lineId]: Pick }, unplaced: Array<Pick & { lineId, reason }>, liturgical, updatedBy, timestamp }
// Pick = song facts copied for display + this service's notes
{ songId: "<hex>", title, type, number, hymnal, author, notes }
// serviceDetails.elements[]  — selection/content of song lines are written ONLY by the server from picks
{ id: "ln_xxxxxxxxxxxx", type, content, reference, notes, required, selection?: Pick & { content: label } }
// song_usage  (unique index on songId)
{ _id, songId: ObjectId, title, type, uses: [{ dateUsed, service, addedBy }] }
```

## Review Focus

1. **Pastor renames a song line's label** ("Opening Hymn" → "Gathering Hymn"): the line gets a new id, so its pick would become unplaced. The pastor must see which picks will drop off before saving and be able to cancel. → test in Task 3 and Task 13.
2. **Stale worship card after the pastor removed a line**: saving a pick for a vanished line is refused with "This line was removed by the pastor — your card will reload", never dropped or moved. → test in Task 7.
3. **Searching by number or with punctuation**: "779", "#779", "eagles wings" for "On Eagle's Wings", and "Oh how I love" for "O How I Love Jesus" all find the song; a number shows every hymnal's match with the hymnal named. → test in Task 2.
4. **Adding a song someone else just added** (catalog cached up to 60 s): the server answers "exists" with that song and the form offers "Use this one". → tests in Task 5 and Task 11.
5. **An old pick with no number for a hymn now in two books** (number-less "Amazing Grace", no hymnal): goes on the keeper list, never auto-attached. → test in Task 16.

---

### Task 1: Title cleanup and song identity (`songIdentity.js`)

**Files:**

- Create: `src/lib/songIdentity.js`, `src/lib/songIdentity.test.js`
- Modify: `src/lib/songHistory.js` (make `normalizeTitle` re-export `titleKey`)

**Interfaces:**

- Produces:
  - `MAIN_HYMNALS: Array<{ id, name, book }>` (the three above, in that order)
  - `titleKey(title: string): string`
  - `cleanTitle(raw: string): string`
  - `normalizeHymnNumber(raw: string): string` — strips `#`, spaces, leading zeros
  - `hymnalLabel(hymnal: string): string` — "cranberry" → "Cranberry"; other names unchanged
  - `withArtistSuffix(title: string, author: string): string` → `"O Holy Night (Chris Tomlin)"`
  - `identityKeys(song): string[]` — hymn: `h|<titleKey(hymnal)>|t|<titleKey(title)>` plus `h|<titleKey(hymnal)>|n|<number>` when it has a number; contemporary: `c|t|<titleKey(title)>`
  - `prepareSong(input): { ok: true, song } | { ok: false, errors: string[] }` — cleans title (and an "Other hymnal" name with `cleanTitle`), normalizes number, trims author/links, sets `titleKey` + `identity`. Errors: missing title; missing type; hymn without hymnal; main-hymnal hymn without number.

Cleanup rules for `cleanTitle`: trim and collapse spaces; curly quotes/apostrophes → straight; title case, with small words (a, an, and, as, at, but, by, for, from, in, into, nor, of, on, or, so, the, to, up, with, yet) lowercase except first, last, and after `:` / `(` / `—`; "O" always capital; words with an inner capital (MercyMe, CeCe) kept as typed; each hyphenated part capitalized; digits/commas kept ("10,000 Reasons").

- [ ] **Step 1: Write failing tests** in `songIdentity.test.js`:

```js
expect(cleanTitle("  amazing   grace, how sweet the sound ")).toBe("Amazing Grace, How Sweet the Sound");
expect(cleanTitle("on eagle’s wings")).toBe("On Eagle's Wings");
expect(cleanTitle("o come, all ye faithful")).toBe("O Come, All Ye Faithful");
expect(cleanTitle("i can only imagine (MercyMe)")).toBe("I Can Only Imagine (MercyMe)");
expect(cleanTitle("10,000 reasons (bless the lord)")).toBe("10,000 Reasons (Bless the Lord)");
expect(cleanTitle("lord of all hopefulness")).toBe("Lord of All Hopefulness");
expect(cleanTitle("god-given grace")).toBe("God-Given Grace");
expect(titleKey("Shine, Jesus, Shine!")).toBe("shinejesusshine");
expect(normalizeHymnNumber(" #0638 ")).toBe("638");
expect(identityKeys({ type: "hymn", title: "Amazing Grace", hymnal: "cranberry", number: "779" })).toEqual(["h|cranberry|t|amazinggrace", "h|cranberry|n|779"]);
expect(identityKeys({ type: "hymn", title: "Old Rugged Cross", hymnal: "Lutheran Service Book" })).toEqual(["h|lutheranservicebook|t|oldruggedcross"]);
expect(identityKeys({ type: "contemporary", title: "O Holy Night (Chris Tomlin)" })).toEqual(["c|t|oholynightchristomlin"]);
expect(prepareSong({ type: "hymn", title: "x", hymnal: "green" })).toEqual({ ok: false, errors: ["A Green hymn needs its number"] });
expect(prepareSong({ type: "hymn", title: "sweet hour of prayer", hymnal: "lutheran service book" }).song).toMatchObject({ title: "Sweet Hour of Prayer", hymnal: "Lutheran Service Book", titleKey: "sweethourofprayer" });
```

- [ ] **Step 2:** `npx jest src/lib/songIdentity.test.js` → FAIL (module not found).
- [ ] **Step 3:** Implement the interfaces above in `src/lib/songIdentity.js`; in `songHistory.js` replace `normalizeTitle`'s body with a re-export of `titleKey` (keep the name exported).
- [ ] **Step 4:** `npx jest src/lib` → PASS (existing songHistory tests still pass).
- [ ] **Step 5:** Commit `feat: song title cleanup and identity keys`.

### Task 2: Song search and "Did you mean" (`songSearch.js`)

**Files:** Create `src/lib/songSearch.js`, `src/lib/songSearch.test.js`

**Interfaces:**

- Consumes: `titleKey`, `normalizeHymnNumber`, `hymnalLabel` (Task 1)
- Produces:
  - `CatalogSong = { _id: string, title, type, hymnal?, number?, tune?, author?, hymnaryLink?, songSelectLink?, youtubeLink? }`
  - `searchSongs(catalog: CatalogSong[], query: string, limit = 8): CatalogSong[]`
  - `similarSongs(catalog: CatalogSong[], title: string, limit = 5): CatalogSong[]`

Ranking for `searchSongs` (first applicable tier wins, stable within tier, hymns of main hymnals before others): query that normalizes to digits → hymns with exactly that number; title key starts with query key; every query word (words = runs of a-z0-9, "oh" treated as "o") is a prefix of some title word; title key contains query key; typo tier: every query word ≥4 letters within Damerau-Levenshtein 1 (≥8 letters: 2) of some title word. Queries under 2 characters return `[]`.
`similarSongs`: title-key edit distance ≤ 25% of the longer key, or word-set overlap (Jaccard) ≥ 0.6; sorted by closeness.

- [ ] **Step 1: Failing tests** with a small catalog (Amazing Grace cranberry 779 + green 448, On Eagle's Wings, O How I Love Jesus, Be Thou My Vision 793, Blessed Assurance blue 699, 10,000 Reasons):

```js
expect(searchSongs(cat, "779").map((s) => s.hymnal)).toEqual(["cranberry"]);
expect(searchSongs(cat, "#779")).toHaveLength(1);
expect(searchSongs(cat, "amazing").map((s) => s.hymnal)).toEqual(["cranberry", "green"]);
expect(searchSongs(cat, "eagles wings")[0].title).toBe("On Eagle's Wings");
expect(searchSongs(cat, "oh how i love")[0].title).toBe("O How I Love Jesus");
expect(searchSongs(cat, "be thou my vison")[0].title).toBe("Be Thou My Vision"); // typo tier
expect(searchSongs(cat, "a")).toEqual([]);
expect(similarSongs(cat, "Blesed Assurance")[0].title).toBe("Blessed Assurance");
expect(similarSongs(cat, "Ten Thousand Reasons")).toEqual([]); // documents the limit: not a typo
```

- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS.
- [ ] **Step 5:** Also assert `searchSongs` over 1,500 generated songs finishes in < 20 ms (one `performance.now()` check). Commit `feat: song search with typo tolerance`.

### Task 3: Permanent line ids (`lineIds.js`)

**Files:** Create `src/lib/lineIds.js`, `src/lib/lineIds.test.js`

**Interfaces:**

- Produces:
  - `newLineId(): string` — `"ln_"` + 12 chars `[a-z0-9]` from `crypto.getRandomValues` (works in browser and Node 22)
  - `assignLineIds(previous: Element[], lines: string[], classify: (line) => type): Element[]` — matches each text line to a previous element: pass 1 exact text (case-insensitive), pass 2 same label (text before `:`), each previous element used once, in order. A matched element keeps its id, type, reference, notes, required and `selection` and takes the new text; a previous element whose id already appeared earlier is treated as unmatched (legacy duplicate ids). Unmatched lines get `newLineId()`, `classify(line)`, `selection: null`. Never derives an id from text, type or date.
  - `songLineIds(elements): string[]` — ids of `song_hymn` lines
  - `picksWithoutLine(elements, picks): Array<{ lineId, label, title }>` — picks whose lineId is not a song line in `elements`

- [ ] **Step 1: Failing tests:** reorder keeps ids; inserting a song line between two song lines gives only the new line a new id and leaves both picks on their lines; editing a song line's text after the colon keeps its id; **renaming the label ("Opening Hymn" → "Gathering Hymn") gives a new id and `picksWithoutLine` reports the old pick** (Review Focus 1); two previous elements sharing one id → only the first keeps it; 1,000 `newLineId()` calls are unique and match `/^ln_[a-z0-9]{12}$/`.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat: permanent random line ids`.

### Task 4: Real-Mongo test harness, transactions, indexes, fixture export

**Files:**

- Modify: `package.json` (devDependency `mongodb-memory-server`; script `"test:live": "jest --testPathPattern liveShape"`)
- Create: `src/tests/helpers/memoryMongo.js`, `src/lib/dbTransaction.js`, `src/lib/dbIndexes.js`, `src/lib/dbIndexes.test.js`, `scripts/export-live-fixture.js`

**Interfaces:**

- Produces:
  - `startMemoryMongo(): Promise<{ client, db, stop() }>` — `MongoMemoryReplSet` (1 node, so transactions work), db `church`
  - `withTransaction(client, fn: (session) => Promise<T>): Promise<T>` — `client.startSession()` + `session.withTransaction`, always ends the session
  - `ensureIndexes(db): Promise<void>` — `songs.identity` unique; `song_usage.songId` unique; `service_songs.date` unique; `serviceDetails.date` unique
  - `scripts/export-live-fixture.js` — read-only; writes canonical EJSON of `songs`, `service_songs`, `serviceDetails`, `song_usage` to `~/zionsync-fixtures/<ISO time>/`, round-trip-checked; prints the folder

- [ ] **Step 1: Failing test** `dbIndexes.test.js` (`@jest-environment node`): after `ensureIndexes`, inserting two songs with `identity: ["c|t|x"]` throws code 11000; a hymn `["h|cranberry|t|a","h|cranberry|n|1"]` and another `["h|cranberry|t|b","h|cranberry|n|1"]` clash on the number; the same title in green does not clash.
- [ ] **Step 2–4:** FAIL → implement → PASS. (First run downloads the mongod binary.)
- [ ] **Step 5:** Run the export script once against live (read-only) and note the folder in the task file. Commit `test: memory replica set harness, indexes, fixture export`.

### Task 5: Song store and songs API (the only way songs are created or changed)

**Files:**

- Create: `src/lib/songStore.js`, `src/lib/songStore.test.js`, `src/app/api/songs/[id]/route.js`, `src/app/api/songs/[id]/links/route.js`, `src/app/api/songs/catalog/route.js`
- Modify: `src/app/api/songs/route.js` (+ its test), `src/lib/validation.js` (drop the song schema fields now owned by `prepareSong`)

**Interfaces:**

- Consumes: `prepareSong`, `withArtistSuffix`, `titleKey` (Task 1); `withTransaction` (Task 4)
- Produces:
  - `createSong(db, input): { status: "created" | "exists", song } | { status: "invalid", errors }` — contemporary whose title key equals any hymn's title key: requires `author` (error "This title is also a hymn — add the artist") and saves `withArtistSuffix(title, author)`; duplicate-key error 11000 → returns the existing song found by `identity` as `"exists"`
  - `updateSong(db, id, fields): { status: "updated", song } | { status: "clash", song } | { status: "invalid", errors } | { status: "missing" }` — re-runs `prepareSong` and the hymn-title rule above on the merged record; keeps `_id`, notes, history; if the title changed, also updates `title` copies in `song_usage` and in every pick/selection with this songId (in one transaction)
  - `setSongLinks(db, id, { hymnaryLink?, songSelectLink?, youtubeLink? })` — links only, same copy-update for picks
  - `catalogSongs(db): CatalogSong[]` — projection of the `CatalogSong` fields, empty fields omitted, `_id` as hex string
  - Routes: `POST /api/songs` → `createSong` (201 created / 200 exists with `{ status, song }` / 400); `PATCH /api/songs/[id]` → `updateSong` (200 / 409 `{ song }` / 400 / 404); `PATCH /api/songs/[id]/links` → `setSongLinks`; `GET /api/songs/catalog` → `{ songs }` with header `Cache-Control: public, s-maxage=60, stale-while-revalidate=600`; `GET /api/songs` (Song Database list) unchanged; `DELETE /api/songs?id=` marks history by `songId`.
  - The old upsert-by-title in `POST /api/songs` is deleted.

- [ ] **Step 1: Failing tests** (`songStore.test.js` on the memory replica set, after `ensureIndexes`): create cleans the title; a second create of "amazing grace!" in cranberry returns `"exists"` with the first song's `_id` (Review Focus 4); create "O Holy Night" contemporary when a hymn "O Holy Night" exists → invalid without author, title "O Holy Night (Chris Tomlin)" with it; renaming a song to another song's title → `"clash"`; renaming updates the `title` copy in a pick that references it; a POST with `{ title, type }` and an extra `number` for a contemporary song stores no number. Route test: `POST /api/songs` with only `{ title: "x" }` → 400.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat: song store; songs API cannot create duplicates`.

### Task 6: History, "sung N times" and "last sung" follow the song id

**Files:**

- Modify: `src/lib/songUsageSync.js` (+test), `src/lib/songHistory.js` (+test), `src/app/api/song-usage/route.js` (+test), `src/components/ui/LastUseNote.jsx` (+test)
- Delete: `src/lib/songRotation.js`; all `rotationStatus` writes

**Interfaces:**

- Produces:
  - `syncSongUsageForDate(db, dateStr, picks: { [lineId]: Pick }, { service, addedBy }, session?)` — that date's uses match the picks exactly, keyed by `songId`: removes this date's uses from songs no longer picked (atomic `$pull` with the day window), adds one use per picked song, creates `{ songId, title, type, uses }` when the song has no history doc
  - `refreshSongStats(db, songIds: ObjectId[], session?)` — `usageCount` = total uses for that songId; no rotation status
  - `findPreviousUse(serviceSongs, songId: string, beforeDate): { date, notes } | null` — reads `doc.picks`
  - `GET /api/song-usage?songId=<hex>&months=` — replaces `?title=`; POST (manual history add) takes `songId`
  - `LastUseNote` prop `songId` replaces `title`
  - `titlePattern` and `pickTarget` are deleted.

- [ ] **Step 1: Failing tests:** two different songs with the same title in different hymnals keep separate counts (the My Hope case: #596 one use, #597 two uses → `usageCount` 1 and 2); swapping song A for B on a date moves that date's use from A to B and leaves A's other dates alone; `findPreviousUse` matches by songId even when the stored title copy differs.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat: song history keyed by song id; remove rotation status`.

### Task 7: Saving picks (`pickStore.savePicks`, `POST /api/service-songs`)

**Files:**

- Create: `src/lib/pickStore.js`, `src/lib/pickStore.test.js`
- Modify: `src/lib/serviceElements.js` (+test), `src/app/api/service-songs/route.js` (+test)

**Interfaces:**

- Consumes: `withTransaction`, `syncSongUsageForDate`, `songLineIds`
- Produces:
  - `applyPicksToElements(elements, picks): Element[]` — replaces `applySelectionsToElements`; song line with a pick → `selection = { ...pick, content: label }`, `content = "<label>: <formatSongDetails(pick)>"`; without → `selection: null`, `"<label>: <Awaiting Song Selection>"`. Slot keys (`song_N`, `slotKeyForIndex`, `SONG_SLOT_PREFIX`) are deleted.
  - `formatSongDetails(pick)` uses `hymnalLabel`; a hymn with no number prints `"Title (Hymnal)"`.
  - `savePicks(client, db, { date, picks: { [lineId]: { songId, notes } }, updatedBy }): { status: "saved", picks } | { status: "line-gone", lineIds } | { status: "unknown-song", songIds }` — loads the songs by id, builds full Picks from the song records (title/type/number/hymnal/author come from the song, never the request), refuses lineIds that are not song lines in the current `serviceDetails`, then in one transaction sets `service_songs.picks` and `$set`s only the changed song lines' `content`/`selection` addressed by line id (`elements.$[l0].content` with `arrayFilters: [{ "l0.id": lineId }, ...]`), never by array position, so a concurrent pastor reorder cannot misplace it. History sync runs after the transaction (advisory; failure logged, save still succeeds).
  - `POST /api/service-songs` → `savePicks` (200 / 409 `{ error: "This line was removed by the pastor — your card will reload.", lineIds }` / 400); `GET ?date=` returns `{ date, picks, unplaced }`; `GET` (all) returns `[{ date, picks }]` projected for last-sung. The request-body logging is removed.

- [ ] **Step 1: Failing tests** (memory replica set): a pick saved for line B stays on line B after the pastor inserts a song line before it; a request claiming `title: "Wrong"` stores the song's real title; a pick for a removed line → `"line-gone"` and nothing written (Review Focus 2); an unknown songId → `"unknown-song"`; clearing a pick sets the line back to awaiting and removes that date's use.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat: picks saved by line id and song id, server-owned`.

### Task 8: Saving the order of worship (`pickStore.saveOrder`, `POST /api/service-details`)

**Files:** Modify `src/lib/pickStore.js` (+test), `src/app/api/service-details/route.js`; create `src/app/api/service-details/route.test.js`

**Interfaces:**

- Produces: `saveOrder(client, db, { date, type, content, setting, elements }): { status: "saved", unplaced: Array<{ lineId, label, title }> } | { status: "invalid", errors }` — rejects (400) an element without an id or two elements sharing one id; ignores any `selection` in the request; in one transaction writes the order and re-applies `service_songs.picks` with `applyPicksToElements`; picks whose line is gone move to `service_songs.unplaced` with `reason: "line removed <date>"` (kept, never shown). `POST /api/service-details` → `saveOrder`. GET behavior unchanged (reliability item 6 is out of scope).

- [ ] **Step 1: Failing tests:** a pastor save carrying a stale `selection` for a line does not change the worship team's pick; removing a picked song line moves its pick to `unplaced` and returns it; duplicate ids → 400.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat: order-of-worship save never overwrites picks`.

### Task 9: Merge, delete and the worship tools on song ids

**Files:** Modify `src/app/api/songs/merge/route.js` (+test), `src/app/api/song-usage/{check,congregation-comfort,new-songs,suggestions,seasonal-gaps,seasonal-type-distribution}/route.js`, `src/app/api/liturgical/seasonal-transition/route.js`, `src/lib/SongSuggestionEngine.js` (+tests), `src/components/ui/SongRediscoveryPanel.jsx`, `src/scripts/check-db-structure.js`

**Interfaces:**

- Produces: merge `POST /api/songs/merge { sourceId, targetId }` in one transaction: moves source's uses into target's history doc (one doc per songId), rewrites every pick/selection with `songId === sourceId` to the target's facts (keeping each pick's notes), copies source links into empty target links, deletes the source, refreshes `usageCount`. Every analytics route joins songs ↔ history by `songId`, never by title.

- [ ] **Step 1: Failing tests:** merge of two songs keeps every use and every pick's notes and leaves no reference to `sourceId` in `service_songs` or `serviceDetails`; `SongSuggestionEngine` tests updated to id-keyed history.
- [ ] **Step 2:** `grep -rn "title:" src/app/api/song-usage src/lib/SongSuggestionEngine.js` lists each title join; convert each. Remove the dead `services` read (songRotation is gone) and the `service_details` read in `check-db-structure.js`.
- [ ] **Step 3–4:** implement → `npx jest` PASS.
- [ ] **Step 5:** Commit `refactor: merge and worship tools use song ids`.

### Task 10: Quick Add from the reference library through the same doors

**Files:** Modify `src/app/api/reference-songs/import/route.js` (+tests `route.test.js`, `route.history.test.js`), `src/components/ui/QuickAddModal.jsx` (+test), `src/tests/quickAddWorkflow.e2e.test.js`

**Interfaces:**

- Consumes: `createSong` (Task 5), `savePicks` (Task 7)
- Produces: `POST /api/reference-songs/import { referenceSongId, serviceDate, lineId, updatedBy }` → `createSong` from the reference song (an `"exists"` result uses that song), then `savePicks` merging into the date's current picks. `QuickAddModal` lists song lines by `id` and sends `lineId` (no `position`).

- [ ] **Step 1:** Update tests: Quick Add of a title that exists in another spelling attaches the existing song (no new song); the pick lands on the chosen line id.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat: Quick Add uses the song store and line ids`.

### Task 11: Song catalog hook, song picker and "Add new song" form

**Files:** Create `src/hooks/useSongCatalog.js`, `src/components/ui/SongPicker.jsx`, `src/components/ui/AddSongForm.jsx` and a test for each component

**Interfaces:**

- Consumes: `searchSongs`, `similarSongs` (Task 2); `cleanTitle`, `withArtistSuffix`, `MAIN_HYMNALS`, `hymnalLabel` (Task 1); `/api/songs/catalog`, `POST /api/songs`
- Produces:
  - `useSongCatalog(): { songs: CatalogSong[] | null, error, addSong(song), replaceSong(song) }` — one fetch per page load shared by all callers (module-level promise)
  - `<SongPicker pick songs onPick(song) onClear() onAddNew(typedText) />` — empty pick: search box (placeholder "Type a title or hymn #"), up to 8 matches showing title, `#number Hymnal` or author; arrow keys + Enter; last row "+ Add as new song" appears only when the query is ≥ 3 characters and no match has the same title key. Typing without choosing saves nothing. With a pick: locked line "Title #779 (Cranberry)" or "Title — Author" and a ✕ to clear.
  - `<AddSongForm initialTitle songs onCreated(song) onCancel />` — fields: title; Hymn / Contemporary; hymn → hymnal select (Cranberry, Green, Blue, Other hymnal…) where Other shows a picker of other hymnal names already in `songs` plus "new name" text; number (required for the three main books, optional otherwise); contemporary → artist (required when the title key matches a hymn). Shows "Did you mean…?" (`similarSongs`, each with "Use this one") above "Will be saved as: <cleaned title>". Submit → `POST /api/songs`; `"exists"` → shows that song with "Use this one" (Review Focus 4); `invalid` → shows the server's errors.

- [ ] **Step 1: Failing tests:** typing "amaz" lists both Amazing Graces with their hymnals; choosing one calls `onPick` with that song; typing "Xyz Unknown Song" shows "+ Add as new song" and leaving the box calls nothing; the form previews "Will be saved as: On Eagle's Wings" for "on eagle’s wings"; an `"exists"` response renders "Use this one"; a Green hymn without a number cannot be submitted.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat: song picker and add-new-song form`.

### Task 12: Worship card (desktop + phone) on picks

**Files:** Modify `src/components/ui/SongSection.jsx` (+`SongSection.copyNotes.test.jsx`), `src/components/ui/ServiceSongSelector.jsx` (+test), `src/components/ui/WorshipTeam.jsx`, `src/components/ui/MobileWorshipServiceCard.jsx`

**Interfaces:**

- Consumes: `useSongCatalog`, `SongPicker`, `AddSongForm` (Task 11); `PATCH /api/songs/[id]/links`; `POST /api/service-songs` (Task 7); `LastUseNote` with `songId` (Task 6)
- Produces: card state `{ [lineId]: { songId, notes } }` built from `serviceDetails.elements` song lines (`id`, label) and `GET /api/service-songs?date=` picks. `SongSection` = label + `SongPicker` (or `AddSongForm` when adding) + the song's two link boxes (Hymnary/SongSelect by type, YouTube) that save to the song on blur via the links route and update the catalog + every open pick of that song + `LastUseNote` + notes box. The Hymn/Contemporary toggle, hymn # box and hymnal dropdown are removed. Save posts only `{ date, picks, updatedBy }`; the per-pick `/api/songs` POSTs and the whole-order `/api/service-details` POST are deleted; the response's picks refresh the card. A 409 shows its message and reloads the card. The 4-week repeat check uses `?songId=`; the missing-links check reads the song's links. `WorshipTeam` no longer loads `/api/songs` (catalog hook instead).

- [ ] **Step 1: Failing tests** (`ServiceSongSelector.test.jsx`, fetch mocked): picking then saving posts `picks` keyed by the element's `id` with `songId` and no title; the save makes no request to `/api/songs` or `/api/service-details`; a 409 response shows "This line was removed by the pastor — your card will reload." and refetches.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** `MONGODB_URI="mongodb://127.0.0.1:1/x" npx next build` succeeds. Commit `feat: worship card picks songs from the database`.

### Task 13: Pastor's editor and presentation tab on line ids

**Files:** Modify `src/components/ui/PastorServiceInput.jsx` (+`PastorServiceInput.override.test.js`), `src/components/ui/SignupSheet.jsx`, `src/components/ui/MobileServiceCard.jsx`

**Interfaces:**

- Consumes: `assignLineIds`, `picksWithoutLine` (Task 3); `POST /api/service-details` (Task 8)
- Produces: `parseServiceContent` becomes `assignLineIds(previousElements, lines, classifyLine)`; the content-derived `newId` and the id regeneration in `handleElementTypeChange` are deleted (a type change keeps the id); `elementDetails` stays keyed by line id. Before saving, `picksWithoutLine` lists picks that would drop off; if any, the confirm dialog says "These songs will come off the order of worship:" with "<label> — <title>" per pick (replaces the "song count will decrease" check, Review Focus 1). The save sends elements without `selection`. In `SignupSheet`, the `onSave` best-match scoring block is deleted (send `serviceData.elements` as is) and the refresh merge's `song-${index}` matching (≈ lines 380–470) matches by `id`.

- [ ] **Step 1: Failing tests:** renaming "Opening Hymn" to "Gathering Hymn" on a service with a pick shows the drop-off dialog naming that song; reordering lines keeps every id; changing a line's type keeps its id; saved elements contain no `selection`.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** build succeeds; commit `feat: pastor editor keeps permanent line ids`.

### Task 14: Song Database page

**Files:** Modify `src/components/ui/SongDatabase.jsx` (+`SongDatabase.test.jsx`)

**Interfaces:**

- Consumes: `PATCH /api/songs/[id]`, `POST /api/songs` (`AddSongForm` for "Add song"), `DELETE /api/songs?id=`, `GET /api/song-usage?songId=`, merge route
- Produces: the edit form edits title, type, hymnal, number, tune, author, links, notes, song order through `PATCH` and shows the server's `invalid`/`clash` message ("Another song already has this title in Cranberry: …"); "Add song" uses `AddSongForm`; history view by `songId`; the Rotation Status column, badges and `getRotationStatusDisplay` are removed; hymnal labels via `hymnalLabel`.

- [ ] **Step 1: Failing tests:** saving an edit that clashes shows the clash message and keeps the form open; no "Rotation Status" text renders.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat: Song Database edits through the song store`.

### Task 15: Hymnal index fetch

**Files:** Create `scripts/hymnals/fetch-hymnals.js`, `scripts/hymnals/parseHymnaryPage.js`, `scripts/hymnals/parseHymnaryPage.test.js`, output `scripts/hymnals/data/{ELW2006,LBoW1978,WOV}.json` (committed: public index data — number, title, tune)

**Interfaces:**

- Produces: `parseHymnaryPage(html): Array<{ number: string, text: string, tune: string }>` (rows of the index table whose first cell is a number; HTML entities decoded); data files `[{ number, title: cleanTitle(text), tune, book }]` limited to the hymn ranges in Global Constraints.

- [ ] **Step 1: Failing test** on a saved snippet of `WOV?page=0` (store as `scripts/hymnals/__fixtures__/wov-page0.html`): row 626 → `{ number: "626", text: "People, look east. The time is near", tune: "BESANÇON" }`; `GABRIEL&#039;S MESSAGE` decodes to `GABRIEL'S MESSAGE`.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Run the fetch (pages until a page yields no new numbers, 5 s apart). It must stop with an error if any page parses to 0 rows before the range is covered (ELW page 0 parsed to 0 rows on 2026-11-22 — inspect it before trusting the parser). Expected counts: ELW 655, LBW 569, WOV 177; print any missing numbers. Commit `feat: hymnal index data for Cranberry, Green, Blue`.

### Task 16: One combined conversion script

**Files:** Create `scripts/convert-song-identity.js`, `scripts/conversion/steps.js`, `scripts/conversion/steps.test.js`, `scripts/conversion/report.js`; decisions file `~/zionsync-backups/song-identity-decisions.json` (outside the repo)

**Interfaces:**

- Consumes: everything in Tasks 1, 3, 4, 6, 15
- Produces: `runConversion(db, { hymnals, decisions }): { counts, keeperList, titleChanges, lineChanges, cleanupExamples }` (pure over a db handle, so the dry run and the apply run the same code). Steps, in order:
  1. Every `serviceDetails` element gets a fresh `newLineId()` (legacy ids, including the 11 services with shared ids, are discarded).
  2. `service_songs.selections.song_N` → the Nth `song_hymn` line's id (**service_songs is the source of truth**); a selection with no Nth line, and the one service_songs record with no order, go to `unplaced`. List every line whose shown song changes.
  3. Hymnals: an existing hymn matching by hymnal + number **and** title key (or title key within `similarSongs` distance) keeps its `_id` and takes the hymnal's title and tune (each title change listed); hymnal + number with a different title → keeper list (never renamed by number alone); existing hymns not in the books → keeper list ("which hymnal is this from?"); everything else inserted with `source`.
  4. Same hymnal + same title key, different numbers → tune appended: "My Hope Is Built on Nothing Less (Solid Rock)" / "(Melita)". Contemporary sharing a hymn's title key → keeper list proposing "Title (Author)". Two songs with one identity (e.g. the two "10,000 Reasons") → keeper list proposing a merge (Task 9 merge rules, notes and history kept).
  5. Each pick and each `song_usage` doc gets `songId`: title key + type with exactly one candidate song (narrowed by hymnal/number when the old record has them) is applied, also when the old record has no number; several candidates, none, or a stored number disagreeing with the title → keeper list (Review Focus 5). `song_usage` docs that land on the same song merge (uses concatenated, duplicates per date dropped); deleted/orphaned docs keep their uses.
  6. Pick links: song has no link of that kind → copy the pick's link onto the song; different → keeper list.
  7. Picks/selections rebuilt from song facts + kept notes; `usageCount` recomputed; `identity`/`titleKey` set on every song; `ensureIndexes`.
  8. Verify (returns failures, empty = pass): every pick and every song line selection has a `songId` that exists; line ids unique per service and every placed pick's line is a song line; each song line shows its pick; per-date pick counts and per-pick notes equal the backup's (placed + unplaced); total uses equal the backup's minus listed same-date duplicates; no two songs share an identity key.
- CLI: default = dry run: back up the four collections to `~/zionsync-backups/song-identity-<time>/` (canonical EJSON, round-trip-checked), load them into a memory replica set, run `runConversion` there with the decisions file, write `report.md` beside the backup (counts, keeper list, title changes, line changes, **title-cleanup examples**: every existing title whose `cleanTitle` differs). `--apply` refuses while any keeper-list item lacks a decision, re-backs up, runs the same steps against live with bulk writes, then runs step 8 against live and prints the result.

- [ ] **Step 1: Failing tests** (`steps.test.js`, memory replica set, hand-built records mirroring the live cases): My Hope #596/#597 end as two songs with tune suffixes and `usageCount` 1 and 2; Blessed Assurance's spellings/numbers end in one history doc per hymnal song; number-less "Amazing Grace" with no hymnal goes to the keeper list once cranberry and green both have it; a service with two lines sharing one legacy id ends with two different ids and each line keeps its own pick; verify returns `[]` on the converted data and a failure when a pick's songId is removed.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Add `src/tests/liveShape.test.js`: when `ZIONSYNC_FIXTURE` is set, load that fixture into a memory replica set, run `runConversion` with the decisions file, assert step 8 returns `[]` and the My Hope counts are 1 and 2; otherwise `describe.skip`. Commit `feat: song identity + line id conversion (dry run by default)`.

### Task 17: Dry run and the keeper's decisions

- [ ] **Step 1:** Run the dry run (read-only). Show the keeper `report.md` as a page: the keeper list, title changes, line changes and title-cleanup examples, each in plain words with a proposed answer.
- [ ] **Step 2:** Record the keeper's answers in the decisions file; re-run the dry run until the keeper list is empty and verify passes; run `npm run test:live` with `ZIONSYNC_FIXTURE` set to a fresh export.
- [ ] **Step 3:** Ask the keeper (or the worship team) to spot-check five hymn numbers against a pew hymnal in each book; note results in the task file.

### Task 18: Release (keeper-approved, weeknight)

- [ ] **Step 1:** `npx jest` all pass; `MONGODB_URI="mongodb://127.0.0.1:1/x" npx next build` clean; whole-branch review (superpowers:requesting-code-review).
- [ ] **Step 2:** With the keeper's OK in the same turn: run `--apply` (prints verify result; must be empty), then immediately merge `song-identity` into `main` and push (one push, carrying the 4 earlier local commits). The old app still reads legacy `selections`, which the conversion leaves in place, so the minutes between apply and deploy show the old picks.
- [ ] **Step 3:** `gh api repos/theglow000/ZionPresentationSign-Up/commits/<sha>/status` → success. Re-run step 8 against live; check no `service_songs.timestamp` falls between apply and deploy (a save there would be on legacy fields — re-enter it if so).
- [ ] **Step 4:** In the live app: pick a hymn by number and by part of a title on a phone and a computer; add a new song; confirm the presentation tab shows it; confirm My Hope #596 "sung 1 time", #597 "sung 2 times".
- [ ] **Step 5:** Follow-up task in TASKS.md: remove legacy `selections` fields after two clean Sundays.
