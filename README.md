# welte225.org

The site at the root of `welte225.org`: a landing page for the roll on
which the dissertation *Grünfelds Geist* demonstrates its projects,
and the place where the data about that roll is published.

## What lives where

| Path | Content |
|---|---|
| `/` | the front page: *Träumerei, hummed* (below, `/hummed/`), with an info card leading to the overview |
| `/overview/` | the overview: the projects of the dissertation, the data, the identifiers |
| `/edition.jsonld` | the roll edition of WM 225 in the Roll Edition Format, exported from Roll Desk |
| `/rules` | the editorial principles the edition follows, named by its creation (`principles`, CRM P33 used specific technique) and by an inference that applies one (`applies`, CRMinf J3 applied), one section and anchor per principle, `rules#<id>`, each with its IRI, classes and properties, and the same statements as JSON-LD in the page |
| `/<id>` | identifiers of the edition's entities, whatever they are: a version, a copy, a symbol (whose id reads `symbol_<uuid>`), a feature, an edit, a motivation, a belief. `404.html` sends them on to Roll Desk, which opens at that entity |
| `/mpm/` | the roll's performance reconstructed as Music Performance Markup, exported from MPM Desk |
| `/mpm/<id>` | identifiers of the reconstruction's calls; `404.html` sends them on to MPM Desk's viewer, which opens at that call |
| `/schmitz-225/` | the comparison of TACET's recording of Hans-W. Schmitz's copy with the edition's versions: scripts and derived data, cited by the edition's beliefs about that copy |
| `/licensee-225/` | the comparison of Peter Phillips's and Philippe Gourlin's Licensee copies with the edition's versions: scripts and derived data, cited by the edition's beliefs about version D3, the lost state B2 and Gourlin's copy |
| `/simonton-225/` | the comparison of the 1962/63 recording from Richard C. Simonton's copy with the edition's versions: scripts and derived data, cited by the edition's beliefs about that copy |
| `/punch-225/` | the punch, the bridges and the perforator's advance on every copy that exists as a scan, measured against the dating figures of Hagmann's table: scripts and derived data. The corpus behind it, a dated control and Stanford's red rolls, is kept in condon-dates |
| `/hummed/` | *Träumerei, hummed*, the front page's files: the performance with a pianist's inner voice humming along, rendered live by VocalTractLab from `/mpm/` and a reduction written in MEI; its TypeScript sources, data and research (`hummed/README.md`). `/hummed/` itself sends visitors on to `/` |
| `/described/` | *Träumerei, described*: the performance as a piano roll, a row to each staff position, the notes as the reconstruction renders them and behind them as they were played, with what was said of the playing over the passages it is about; a remark is played with what it wrote brought out (`hummed/README.md`, *Described*). Its code lives in `/hummed/`; `described/remarks.json` holds the remarks until MPM Desk publishes them in `/mpm/work.json` |
| `/take/` | a prototype: a few bars of the roll hummed and tapped along with, the voice read back into the movements of a body by VocalTractLab and brought together with the roll as calls of MPM Desk (`hummed/README.md`, *A take*); its code lives in `/hummed/` |

The identifiers are the edition's `@base`, `https://welte225.org/`, so
every `@id` in `edition.jsonld` resolves to a path here. GitHub Pages
serves files only, hence the redirect page for the entity paths. A
machine asking for an entity gets that page with status 404 and a
`rel=alternate` link to the JSON-LD; content negotiation would need
a proxy in front of the domain.

An entity is named by its id alone. Until September 2026 a copy was
named `copy/<id>`; both the redirect page and Roll Desk still read that,
so links given out then keep working. Since the ids are not all UUIDs –
a motivation goes by a word – the redirect page sends on anything shaped
like an identifier and lets Roll Desk, which holds the ids, say where it
knows none.

The start of an id names the entity as well, eight characters of its
UUID at least (`/19fd4209`, `/symbol_05589b14`), as long as no other id
starts the same way; Roll Desk settles the address on the full id. Its
suggested citations give that short form, longer where eight characters
are shared.

Data of further projects goes into directories of its own, with a
line in the redirect table of `404.html` for their entity paths.

## Publishing the edition

`edition.jsonld` is the only copy of the edition. Roll Desk loads it
from this repository and does not bundle one of its own; the test
sample in linked-rolls is a frozen export of an earlier format
version, not the edition. To publish a change, export the edition
from Roll Desk and replace the file here. Identifiers must not change
between exports; the format keeps them.

## Versions and citations

The edition states its version (`version`, read as `owl:versionInfo`)
and the day that version was published (`creation.publicationDate`).
Version 1.0 was published on 2 October 2026. Every push to `main` that
changes `edition.jsonld` releases a version, tagged `v<version>`, so
that a cited version names one state of the file and can be fetched by
its name (`.github/workflows/tag-version.yml`):

- A version raised by hand, in Roll Desk's metadata dialog or in the
  file, together with its date, is tagged as it stands. Raise it so for
  a release that deserves a number of its own.
- A change that keeps a version tagged already is released as the next
  patch version: the workflow raises the last number (1.0 to 1.0.1,
  1.0.1 to 1.0.2), sets the publication date to the day, commits that
  as github-actions and tags it (`.github/release-edition.mjs`). It
  rewrites only those two fields, and only in a file written as Roll
  Desk writes it; otherwise it fails and the version has to be raised
  by hand.

After such a push a local checkout of `main` is one commit behind the
remote until it pulls.

Roll Desk's suggested citation, in English and in German, names beside
the version the commit whose file the reader saw: it hashes the bytes it loaded and looks among the latest commits
touching `edition.jsonld` for the one holding exactly those. Where none
does, as in the minute before GitHub Pages serves a new push, the
citation names no commit rather than a wrong one. A siglum or a place
along the roll is cited precisely only with that commit; an IRI holds
as long as the entity does.

## Places along the roll

Every place the edition gives along the roll, in its notes as in Roll
Desk, is a place on the axis: millimetres of St1's paper, counted from
where its scan begins. The file names St1 as `referenceCopy`.

The file holds each copy's features and tears at the copy's own places,
as they were read, and beside them the alignment that carries them onto
the axis: `x_axis = (x + shift) · scale`. The alignment is found by
matching the copy's notes with St1's and records how well it rests
(notes matched, residual, standard error of the scale) and when it was
found. A script that reads the file without linked-rolls has to apply
it; `importJsonLd` does.

What the scales say about the paper is worked out, not stated: how far
each copy's paper has stretched along the roll, and how long Licensee
and green paper are against red. As of 28 September 2026 St2 stands at
+0.20 %, Wi1 at −0.18 % and St1 at −0.02 %, each ± 0.11 %; Licensee
paper at 0.7684 and green at 0.7733 of red, ± 0.0017. The 8.3 ft/min
read off Ch1's `.ann` gives a ratio 9.3 % above the Licensee paper's,
which `alignmentProblems` reports.

The file needs linked-rolls after 0.62.0 to be read with its copies in
place; an older Roll Desk puts the aligned copies at their own places.

## Sigla

Identity rests in the IRI. A siglum is not stored: `siglaOf` in
linked-rolls reads it off the stemma as it stands, so it changes when the
stemma does. Whoever cites one names the state it belongs to, and whoever
needs precision cites the IRI.

The notes follow suit. Where a note speaks of a version it holds
`{{<id>}}` rather than a label, and the viewer puts the current siglum
there. So the prose never carries a name the stemma has meanwhile
revised.

A version's letter names the reproducing system it is coded for, its
number counts the generations within that system, and an appended number
marks a branch that leaves a generation. A transfer starts the first
generation of its own system, which is why the Licensee versions count
from one. Where several transfers enter one system, they count by the
generation they derive from. The main line runs through the child of the
same system that carries the most of the stemma, so a generation with a
single child of its system is continued by it. A version no copy shows at
first hand is in lowercase, whether it is reached only through the
versions derived from it or a copy is merely said to carry it, so that r3
stands to R3 as a reconstructed state to a witnessed one.

A copy's siglum does not change: two letters for the collection the copy
was read in, and a number counting the copies of the roll held there. A
copy is an object rather than a hypothesis, and stays the same copy
whatever the stemma does. What can change is the collection, where one
was attributed wrongly and the correction is a fact about the object.

Sigla of the stemma of 16 September 2026:

| Version | System | Derives from | Formerly |
|---|---|---|---|
| r1 | T-100 | – | A; no copy carries it, the 1963 recording Si1 is said to |
| R2 | T-100 | r1 | B |
| r3 | T-100 | R2 | B2; no copy carries it |
| R4 | T-100 | r3 | C |
| R1.1 | T-100 | r1 | A1 |
| r5 | T-100 | R4 | C1, called C_S until 14 Sept 2026; no copy carries it, TACET's recording Sc1 possibly does |
| L1 | Licensee | r3 | D3 |
| L2 | Licensee | R4 | D1 |
| G1 | T-98 | R4 | D2 |

| Copy | Read in | Roll |
|---|---|---|
| St1 | Stanford University Archive | Condon Roll 47, red T-100 |
| St2 | Stanford University Archive | Condon Roll 48, red T-100 |
| Wi1 | Marc Widuch | red T-100 |
| Ch1 | scanned by Spencer Chase, collection unknown | Licensee |
| Bo1 | Peter Both, scanned by Julian Dyer | green T-98 |
| Ne1 | Nigel Nettheim, read by Peter Phillips | Licensee |
| Go1 | Philippe Gourlin, read by Warren Trachtman | Licensee |
| Sc1 | Hans-W. Schmitz | red T-100, known from TACET's recording |
| Si1 | Richard Simonton, now USC Libraries | red T-100, known from the 1963 recording |

Labels used earlier: the copies were named on 16 September 2026
(`e0868e6`), and the dissertation called them S1, S2, W, C, P, B, G, Sc
and Si before that day. The versions were called A, A1, B, B2, C, C1, D1,
D2 and D3 until the same day, and r1, r3 and r5 were in capitals until
18 September 2026, when linked-rolls 0.52.0 began to lowercase them
(linked-rolls `99f28c3`). B1 stood between 10 and 15 September 2026
for readings then given to Stanford's first copy alone, was dissolved into
R2 (`1a7b95d`), and is named nowhere any more: the two notes that reported
that attribution now say what the readings are. Ne1 was called Ph1 until
20 September 2026: the copy was taken for Peter Phillips's own, and he
reports that he read it from Nigel Nettheim's. The word ids of
motivations are identifiers and keep the words they were minted with,
save for a misspelling.
The cleanups were once motivated as `cleanup-b`, `cleanup-b2`, `cleanup-c`
and `cleanup-d3`, after the letters then current. Since the edition moved
to linked-rolls 0.76, every change of a version that derives from another
states whether it is musical or technical, by the two motivations the
vocabulary publishes, and reasons are given for musical changes only. The
cleanups, `redundant-soft-pedal-release` and `closing-release` are
technical changes, and those ids name nothing any more.
On 20 November 2026 reasons of the same kind were merged, and a reason
no longer names the note or chord it applies to, since the place of the
edit gives that. `less-accent-on-f`, `accent-withdrawn` and two reasons
named by UUIDs (`caa296fc`, `ffa13660`) became `accent-reduced`;
`crescendo-onset-moved` and four reasons named by UUIDs (`80f176bd`,
`07e34faf`, `f4eb34a4`, `96621e39`) became `accent-strengthened`;
`grosse-melodische-entwicklung-hin-zum-g` and `b64a5621` went into
`folgen-der-melodischen-kontur`, `5636914a` into `426a0404`,
`swell-behind-upbeat` into `anacrusis-accent`, `held-note-shortened`
and `repetition-tied` into `sauberes-legato`, and `pedal-held-through`
into `verlaengertes-pedal`. The merged ids name nothing any more.
On 21 November 2026 `reperatur-einer-ansonsten-redundanten` was
corrected to `reparatur-einer-ansonsten-redundanten`, and the old id
names nothing any more.

## Publishing the reconstruction

`mpm/` holds the four files of an MPM Desk archive, unzipped: the
transcription with its recordings (`transcription.mei`), the work file
of transformer calls (`work.json`), the MPM the chain wrote
(`performance.mpm`) and the score it is performed against
(`score.msm`). The viewer at `mpmdesk.welte225.org` loads them from
here and bundles none. To publish a change made in the editor, replace
the files. `/hummed/` hums along to them too: after a change, run
`npm run calibrate` there, and its tests (run by CI on every change to
`mpm/`) say whether the voice changed. After a change to the chain, `scripts/recordOutcomes.ts` in
mpm-desk rewrites the last three in a checkout of this repository, and
mpm-desk's tests read that checkout.

The transcription's header describes the takes of the roll and the
print the score is encoded after (the first edition, Breitkopf & Härtel
1839), and records as a change that the repeat is written out. A take,
the emulation of one version of the roll that a recording holds, is a
manifestation named `take-` and the version's id, since an `xml:id`
must not begin with a digit and a UUID may. Its recording names it as
`#take-<id>`, and the work file's `MakeChoice` prefers a take by that
same string. MPM Desk names a take it imports so, taking the id from the
version's IRI, which Roll Desk writes into the MIDI file it exports.

Every note a take plays names, in the `@corresp` of its `<when>`, the IRI
of the symbol of the edition that sounds it (`https://welte225.org/symbol_<uuid>`),
which Roll Desk writes before the note in the MIDI file; a pedal's
`<when>` names the symbols of its steps, and a note of the score the
symbol of the reading the chain took. In the viewer, Base Text opens the
symbol of each reading. Until 23 November 2026 these were the bare ids,
which read against the transcription's own address would name calls of
the reconstruction; they were rewritten as IRIs, and nothing else changed.
One step of the sustain pedal at 180 s names a symbol the edition no
longer holds (`symbol_b9d3b596`).

A call of the reconstruction, one fitted curve, frame, pattern or press,
has the identifier `https://welte225.org/mpm/<id>`, its `id` in
`work.json` being a UUID the editor mints. A prefix of at least eight
characters names the call as well, as long as no second call shares it.
The viewer opens at the call with what it was fitted to marked, and
keeps its own address naming the call selected, so what is on screen
can be cited by copying it. Identifiers must not change between exports.

Until November 2026 the identifiers named segments, claims grouping
several calls. MPM Desk no longer has them, and an address naming one
opens the viewer at its start.

## DNS

At the registrar, the apex needs the A records of GitHub Pages
(185.199.108.153, 185.199.109.153, 185.199.110.153, 185.199.111.153)
and, optionally, the AAAA records (2606:50c0:8000::153 to
2606:50c0:8003::153). `rolldesk` is a CNAME to `pfefferniels.github.io`
and is set as the custom domain of the roll-desk repository.
