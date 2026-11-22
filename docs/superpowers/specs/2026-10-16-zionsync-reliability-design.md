# ZionSync Reliability Rebuild — Design

**Date:** 2026-10-16
**Status:** Draft for the keeper's review

## Why

On 10/18/26 the presentation tab showed the same song on the Opening Hymn and
the Hymn of the Day. Two lines in that order of worship shared one internal
ID; the pastor's editor keys song picks by ID, so his re-save gave both lines
the same song. The same flaw sat in 11 other saved services (Good Friday 4/3/26
among them) and had been listed as "deferred" since the September
stabilization plan.

The keeper's direction: **build a system that cannot make these mistakes, not
one that checks for them afterward — and stop deferring known bugs.** Effort
goes to what the teams actually use; unused features are retired, not fixed.

## How the teams use ZionSync (the keeper's words, summarized)

- **Pastor** enters the order of worship for each service, weeks ahead (as of
  10/16 through 12/27/26).
- **Worship team** opens their Sunday, reads the pastor's scriptures and sermon,
  then picks songs that echo the message. The sending song is usually uplifting,
  but special services can differ. All recent complaints came from this team.
- **Presentation team** uses the finished order of worship. No complaints.
- **A/V team** uses a simple rotation/sign-up tab. No complaints.

The core path — pastor's order of worship → readings and song slots on the
worship card → team saves songs → the right song on the right line → the
presentation team sees it — must be impossible to break silently.

## Goals

1. A song pick can never land on, or be copied to, the wrong line.
2. The readings and sermon always show on the worship card, on phone and
   computer, for every service that has them.
3. Nobody's in-progress edit is ever replaced by a background refresh.
4. Dates sort and compare correctly across years.
5. Reading data never writes data.
6. A song merge either fully happens or doesn't happen at all.
7. A crash shows a friendly message with a way to recover, never a blank page.
8. Less code to break: retire the worship tools nobody uses.

## Non-goals

- No song-suggestion feature. The keeper rejected "fits this Sunday" and "not
  sung in 6 months": the team chooses from the message, and suggestions they
  ignore are clutter.
- No visual redesign. Teams should see the same screens, working correctly.
- No change to how the A/V rotation or sign-ups behave.

## Anti-goals (failure even if it "works")

- Adding detectors, audits or alerts in place of fixing the cause.
- Losing or altering any team's existing songs, notes, sign-ups or the
  pastor's orders of worship during a data conversion.
- Changing what a team must do to get their job done.
- Shipping a change verified only against made-up test data. Today's bug passed
  every test because the tests never contained a real saved service.

## Constraints

- **Pushing `main` deploys to production (Vercel).** The keeper approves every
  push and every write to the live database. Changes go live on weeknight
  evenings, never Saturday or Sunday _(the builder's default; the keeper did not
  name a window)_.
- **Production MongoDB (Atlas) is slow to read in bulk:** ~600 KB of
  `serviceDetails` takes 7–8 s from both gremlin and Vercel; Vercel's default
  request limit is 10 s. Requests must read only what they need.
- **Every data conversion:** back up the affected collections first as
  canonical EJSON that must round-trip before any write; dry-run against an
  in-memory copy of production and report counts; apply; then verify the
  result against the rules below using the live data.
- Pre-commit hook runs lint on staged files and the full jest suite; never
  bypass it.
- Live DB access from gremlin: `~/zionsync/.env.local` (`node --env-file`).

## The work, in order

### 1. Retire the unused worship tools

Evidence (database, 10/16/26): no song has ever been seasonally tagged; the
450-song reference library was loaded March 2025, never edited, and no song was
ever added from it. Rediscovery and the Planning Guide leave no trace and the
keeper believes they're unused.

- Remove from the app: Song Rediscovery, Reference Song Library (with Quick Add
  and its manage modal), Seasonal Planning Guide, Seasonal Tagging Tool, and any
  API routes and library code used only by them.
- **Keep:** the Song Database (list, add, edit, notes, merge) and the page it
  lives on. The Worship tab button keeps working and opens the Song Database.
- **Keep all data** (e.g. `reference_songs`). Code stays recoverable from git;
  the keeper is asking the teams and may bring one or two tools back.

### 2. Permanent line IDs, and song picks attached to lines

**Decided:**

- Every line in an order of worship gets a random, permanent ID when it is
  first created. The ID is never derived from the line's text or type and never
  changes when the text or type is edited.
- Within a service, line IDs are unique — by construction, not by checking.
- **Song picks are stored against the line's ID**, not by position ("the 2nd
  song line"). A pick therefore stays with its line when the pastor adds,
  removes or reorders lines. _(The builder's call, made to meet goal 1: today
  picks are positional, so inserting a song line shifts every later pick —
  the cause of the `orphaned_songs` records.)_
- When the pastor edits the order of worship, each existing line keeps its ID
  if it is still there; new lines get new IDs; a removed song line's pick is
  not silently moved to another line. The existing "song count will decrease"
  warning remains.
- Every place that currently identifies a line by text, label, position, or a
  content-derived ID (pastor's editor and its re-save, the worship picker, the
  presentation tab's merge of refreshed data, `POST /api/service-songs`, the
  song-history sync and last-sung lookups) uses the line ID instead.
- **Each team's save writes only its own data** _(the builder's call, from the
  builder check)_. Today the worship save sends the whole order of worship from
  the browser's copy (it can undo a newer pastor edit), and the pastor's save
  writes picks from his copy (it can undo newer worship picks). After this: the
  worship save writes only picks; the pastor's save writes only the order of
  worship and never overwrites picks. If a team member saves a pick for a line
  the pastor has since removed, the save is refused with a plain message and
  their card reloads — never silently dropped or moved.
- **Data conversion:** every stored service gets fresh unique line IDs, and
  picks are re-attached to lines. **The worship team's saved picks
  (`service_songs`) are the source of truth** _(the builder's call)_: they are
  what the team chose, and the presentation copy is what drifted. Measured
  10/16/26: the two copies disagree on 8 lines across 4 services, all in the
  past; 10/18/26 was already repaired by hand (backup in
  `~/zionsync-backups/fix-101826-*`). The dry run lists every line whose shown
  song changes. One pick has no song line to attach to and one `service_songs`
  record has no order of worship; both are kept on their record as "unplaced"
  (not shown anywhere) rather than deleted. After conversion, for every
  service: IDs are unique; every placed pick points at an existing song line;
  each song line shows the team's pick for it.

**Left to the builder:** ID format; the storage shape for picks; whether the
conversion runs as one script or per collection.

### 3. One shared readings-and-sermon reader

The phone card and the computer view each have their own copy of the code
that finds the readings and sermon. Replace both with one shared, tested
function. This is a consolidation, not a behavior change: there is no known
service where the current rules miss a reading (the October "no scriptures"
complaint was a week with no order of worship shown). Its test runs both
existing copies and the new function over every stored service (exported
fixture of real data) and requires identical results, so the two screens can
never disagree again.

### 4. Background refresh that never overwrites an edit

Three separate timers (main layout every 60 s, Worship tab, Presentation tab)
each download every service (~600 KB, ~7 s). Replace with one shared source
of service data that:

- fetches only what the screen needs (upcoming services, plus a service the
  user opens), and
- never replaces a field the user is currently editing or has not yet saved.

**Left to the builder:** the mechanism (e.g. "changed since" fetches, per-field
merge, pausing while a form is open).

### 5. Dates that compare correctly

`"M/D/YY"` strings are used as identifiers everywhere and are compared and
sorted as text, so `"12/25/24" < "1/5/25"`.

_The builder's call:_ keep `"M/D/YY"` as each record's identifier (changing it
across ~8 collections and every URL is high risk for no user benefit), and:

- add one shared date module that every sort and comparison goes through;
- store a sortable date alongside it where the database must filter or sort by
  range (at least `serviceDetails` and `service_songs`), filled for existing
  records by a conversion;
- no code compares or sorts the `"M/D/YY"` strings directly.

### 6. Reading never writes

`GET /api/service-details` fills in missing `elements`/`liturgical` and saves
them on every read. Fill any missing values once with a conversion, compute
them on save, and make every read side-effect-free.

### 7. All-or-nothing song merges

A merge changes songs, song history, every service that used the song, and
the orders of worship. Make it all-or-nothing (a database transaction, or an
equivalent that leaves no half-merged state), and fast enough to finish well
inside the request limit.

### 8. Friendly errors instead of blank screens

Add app-level error and loading screens: a crash shows a plain message and a
reload button. Nothing a team member typed should be lost by the error screen
itself.

### 9. Housekeeping found along the way

- Pin the seven dependencies still set to `"latest"`.
- Stop logging request bodies (e.g. the service-songs "Surgical update" dumps).
- Correct `THE_RULES.md` Rule 5.
- The September item "`recordSongUsage` runs last and unguarded" is obsolete:
  history is now synced server-side on save. Confirm and close it.

## How we'll know it's right

- Each item's tests include real production data (exported fixtures), not only
  hand-made examples.
- Each data conversion reports before/after counts from its dry run, and its
  verification rules pass against the live data after it is applied.
- Before each push: full test suite, clean build, and an independent review of
  the change.
- After each push: the Vercel deploy succeeds and the affected screen is checked
  against live data.

## Order and release

Items ship separately so any one can be rolled back: 1 → 2 → 3 → 4 → 5 → 6 →
7 → 8 → 9. Item 2 is the largest and most important: it changes stored data
and four screens, and ships alone.
