# ZionSync Song Identity — Pick From the Database — Design

Status: DRAFT, keeper's answers folded in; awaiting final approval (2026-11-22)
Project: ZionSync (`~/projects/zionsync/`). Related: reliability rebuild
(`2026-10-16-zionsync-reliability-design.md`, approved 2026-11-22 without item 1).

## Why

Songs are typed in freehand, and the database is getting messed up. The keeper's words:
"users are free typing things in, and it's screwing up our database because they're not
spelling things right, they're not using punctuation right, slight variations… users should
be able to select from a list instead of completely free typing everything, but clearly the
users are not paying attention to what we're offering them." And: "we need to make sure that
this information is tracked and recorded properly."

What the code does today (checked 2026-11-22):

- The worship song box (`SongSection.jsx`) is free text. Up to 5 suggestions appear, only
  within the Hymn/Contemporary toggle that is on. Ignoring them saves whatever was typed.
  The title is re-capitalized by `spellCheckAndCorrect` (also when a suggestion is chosen).
- The hymn # box and hymnal dropdown are filled separately and freely.
- On every save, `ServiceSongSelector.jsx` POSTs each pick to `/api/songs`, which upserts by
  exact title. Every spelling variant becomes a new Song Database song, and the typed number
  and hymnal overwrite the song's own.
- Song history (`song_usage`), "sung N times" (`songs.usageCount`) and "last sung"
  (`findPreviousUse`) are all keyed by title text with punctuation and capitals stripped.

Damage found in live data (read-only, 2026-11-22):

- 11 of 179 hymn picks have no number. 62 of 150 hymn history records have no number.
- The same hymn appears under different numbers (Blessed Assurance: 699 Blue, 638 and "#638"
  Cranberry; Amazing Grace: 779 and 280; How Great Thou Art: 856 and 532).
- History split across spellings ("O How I Love Jesus" / "Oh How I Love Jesus"), and two
  different hymns merged ("My Hope Is Built on Nothing Less" #596 and #597 share counts;
  the #597 history record carries #596's number and links).
- Title clashes in the Song Database: My Hope #596/#597, "O Holy Night" (contemporary and
  hymn #267), "10,000 Reasons" (two entries).

## Goals

1. **A pick always refers to exactly one Song Database song**, by the song's permanent id.
   A pick cannot be free text.
2. **Every hymn in the church's three hymnals is pre-loaded** with its number, title and
   tune: Cranberry = Evangelical Lutheran Worship (2006), Green = Lutheran Book of Worship
   (1978), Blue = With One Voice (1995). (Keeper confirmed all three, 2026-11-22.)
3. **New songs only when nothing fits.** The song box searches the database as you type; only
   when the song isn't found does "+ Add as new song" appear. Adding shows "Did you mean…?"
   close matches first.
4. **New song titles are cleaned up automatically** (capitals, spacing, quotes and
   apostrophes), with a "Will be saved as: …" preview before saving.
5. **No two songs can clash** (titles compared ignoring capitals, punctuation and spacing):
   no two hymns in the same hymnal share a title or a number, and no two contemporary songs
   share a title. Enforced by the server and a unique database index, not by a check that
   can be skipped.
6. **History, "sung N times" and "last sung" follow the song**, never the title text.
7. **Hymn number and hymnal come from the song.** They can't be retyped on a pick.

## Non-goals

- Retiring the worship tools (keeper keeps them, 2026-11-22). They must keep working on the
  new song records.
- Changing how the pastor enters the order of worship.
- Redesigning the worship card beyond the song box and the new-song form.

## Anti-goals (failure even if it "works")

- Losing or altering any team's picks, song notes, links or history in the conversion.
- Guessing silently. Every uncertain match in the conversion goes on a list the keeper decides.
- A song box that is slower or clumsier than today for the common case (finding a known song).
- Free text sneaking back in through another door: the Song Database's add/edit form, Quick
  Add from the reference library, the mobile card, or the `/api/songs` route itself.
- A detector or alert in place of making the mistake impossible.

## Constraints

- ZionSync's lasting rules: pushing `main` is a release, and the keeper approves every push
  and every live database write. Vercel free plan, so batch pushes. Every data conversion:
  back up (round-trip-checked), dry run with counts, apply, verify against live data. Never
  bypass the pre-commit hook.
- **Atlas is slow** (~30-80 KB/s): never read whole collections in a request. After
  pre-loading, `songs` grows from 183 to roughly 1,500 records, so the song box can't load
  the full song records on every page.
- Hymn source: hymnary.org has numbered indexes (number, first line/title, tune) but no
  download. Its robots.txt allows `/hymnal/` pages with a 5-second crawl delay. Codes:
  `ELW2006` (~740 entries incl. service music, 8 pages, "not proofed"), `LBoW1978`
  (569 entries), `WOV` (202 entries, #601-802, "not proofed"; #699 = Blessed Assurance,
  confirming Blue = With One Voice). The import is a one-time script run from gremlin,
  never a request path.
- Keep `M/D/YY` service identifiers (reliability design decision).

## Approaches considered

1. **Pick from the database, with an "add new song" step** — CHOSEN by the keeper
   (2026-11-22). The box only accepts database songs. New songs come through a short form
   with "Did you mean…?" and automatic title cleanup. The pick stores the song's id, so
   history can't split. Trade-off: the biggest change, and it needs a data conversion.
2. **Pick from the database; new songs only on the Song Database page.** Stricter, but
   someone picking on Thursday night has to leave the card and come back. Rejected: friction.
3. **Keep free typing and match it up on save.** The app guesses the nearest song. Rejected:
   it guesses, and it's a fix-afterwards check, which the project's rules rule out.

## Decided (keeper, 2026-11-22)

- Option 1, as above.
- Pre-load all hymns from Cranberry, Green and Blue.
- **A hymn in several hymnals is a separate song per hymnal**, e.g. "Amazing Grace" Cranberry
  #779 and "Amazing Grace" Green #448 are two songs, each with its own history. The song box
  shows the hymnal beside every match, so the two are told apart there.
- Two different hymns with the same title **in the same hymnal** get the tune in the title,
  e.g. "My Hope Is Built on Nothing Less (Solid Rock)" #596 and "… (Melita)" #597.
- A contemporary song with the same title as a hymn gets the artist in its title, e.g.
  "O Holy Night (Chris Tomlin)". The keeper confirms each such pair on the conversion list.
- **Hymns from other hymnals are allowed.** The add-new-song form's hymnal choice offers the
  three main books plus "Other hymnal", whose name is picked from hymnals already used or
  typed new (and cleaned up like a title). The number is required for the three main books
  and optional for others. Live data so far records only the three books; 11 hymn picks have
  no number (e.g. "Old Rugged Cross", "Sweet Hour of Prayer", "Pass Me Not, O Gentle Savior")
  and may come from elsewhere. The import's dry run lists every existing hymn not found in
  the three books, so the keeper can say where each came from.
- New-song titles are cleaned up automatically, not left to the person typing.

## Builder's calls (for the keeper to check)

- **The hymnal's printed title wins** for pre-loaded hymns: an existing song gets the hymnal's
  title, keeping its id, notes, links and history. The dry run lists every title that would
  change, for the keeper to OK before applying.
- **Service music and psalms are not pre-loaded** (Kyrie settings, canticles, psalm
  numbers). Only the hymns. They can still be added as songs.
- **Contemporary songs are not pre-loaded** (no free numbered source). The ~100 already in
  the database are the starting list.
- **The cleaned title is what gets saved**; the person adding the song can't override it.
  Someone with Song Database access can still fix a title there, under the same uniqueness rule.

## The work

1. **Song records.** Each song keeps its permanent id (its existing `_id`) and has a title,
   a type (hymn/contemporary), and for hymns a hymnal, a number (optional for other
   hymnals) and a tune. A stored identity key carries a unique database index: for hymns,
   hymnal + title key and hymnal + number; for contemporary songs, the title key (title key
   = lowercase letters and digits only). That index is what makes duplicates impossible: an
   insert or rename that would clash fails.
2. **Hymn import** (one-time script, from gremlin): read the three hymnal indexes, build
   the hymn list, merge with existing songs by hymnal + number (keeping each song's id,
   notes, links, history), and report clashes. Back up, dry run, keeper reviews, apply,
   verify. Spot-check a handful of numbers against a pew hymnal (keeper or worship team).
3. **The song box** (desktop and mobile): type to search titles and hymn numbers across
   both hymns and contemporary, ignoring capitals, punctuation and small typos. Each match
   shows title, hymn # and hymnal (or author). Choosing one fills the pick from the song
   record (title, number, hymnal, links); those fields are read-only on the pick. Typing
   without choosing saves nothing.
4. **"+ Add as new song"** at the bottom of the matches: a short form (title; hymn or
   contemporary; for hymns, the hymnal (three main books or "Other hymnal") and number,
   required for the main three; author for contemporary, required when the title matches a
   hymn's). It shows "Did you mean…?" close matches first, then the cleaned-up
   "Will be saved as: …" preview. The server re-cleans and enforces the title key, so a
   direct API call can't bypass it.
5. **Saving a service never creates or edits songs.** The per-pick upsert to `/api/songs`
   goes away. The pick stores the song id plus a copy of the title/number/hymnal for display
   (the presentation line text stays as today).
6. **History follows the song id.** `song_usage`, `usageCount`, "last sung" and the analytics
   routes look songs up by id, not title.
7. **Data conversion** for existing picks (`service_songs`, the selections on
   `serviceDetails` lines) and history: attach each to its song id. Matches by title key
   plus type with exactly one candidate song are applied, also when the old record has no
   number (the number then comes from the song). Anything else goes on a list the keeper
   decides, with nothing guessed: several candidates (e.g. a number-less "Amazing Grace" with
   no hymnal recorded, now in two books), no candidate, or a stored number that disagrees
   with the title (e.g. Amazing Grace stored as #280). The import (step 2) treats
   number/title disagreements the same way: never renamed by number alone. Duplicate songs
   (spelling variants, the two "10,000 Reasons", deleted/orphaned history records) merge
   through the existing merge rules, with all notes and history kept.
8. **Other doors closed**: the Song Database add/edit form, Quick Add from the reference
   library, and `/api/songs` use the same cleanup and title key.

## Left to the builder

- How search is served within Atlas's speed: e.g. a small id/title/numbers list cached in
  the browser and refreshed when songs change, or an indexed server search.
- The exact title-cleanup rules (title case with small words lowercase except first/last,
  straight vs curly quotes, keeping words like "MercyMe" intact). Shown to the keeper with
  examples from real data before shipping.
- The fuzzy-match method for "Did you mean…?" and typo-tolerant search.
- Order relative to reliability item 2 (permanent line IDs). Both change the pick record
  and item 2 hasn't started, so plan ONE combined conversion of pick records.

## How we'll know it's right

- Every pick in live data references a song id. A query for picks without one returns zero.
- The database refuses a second song with the same title key (tested against live-shaped data).
- My Hope #596 shows "sung 1 time" and #597 "sung 2 times"; Blessed Assurance's history is
  in one place.
- A worship-team member can find and pick a known hymn by typing part of its title or its
  number, on phone and on computer, as fast as today.
- No team's picks, notes or history changed in the conversion: before/after counts match,
  checked against the backup.
