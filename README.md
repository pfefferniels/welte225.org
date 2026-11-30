# welte225.org

The site at `welte225.org`: the roll on which the dissertation _Grünfelds Geist_ demonstrates its
projects, and the place where the data about that roll is published. GitHub Pages serves this
repository as it is.

## What lives where

| Path              | Content                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`               | the front page (`index.html`): the reconstruction (`/mpm/`) as a piano roll with its ideas over the passages they are about, played with a pianist's inner voice humming along; a fader leads on to the roll as it was read and corrected, the base text of its takes and the copies on paper. Its code and data live in `/hummed/`                                       |
| `/hummed/`        | the code and data of the front page ([`hummed/README.md`](hummed/README.md)); the address itself redirects to `/`                                                                                                                                                                                                                                                         |
| `/take/`          | the former address of a prototype, hum and tap along with a few bars of the roll, now the take desk of MPM Desk: redirects to MPM Desk's editor                                                                                                                                                                                                                           |
| `/described/`     | the front page's former address: redirects to `/`, keeping the fader's stop named after `#`                                                                                                                                                                                                                                                                               |
| `/overview/`      | the projects of the dissertation, the data, the identifiers                                                                                                                                                                                                                                                                                                               |
| `/edition.jsonld` | the roll edition of WM 225 in the Roll Edition Format, exported from Roll Desk                                                                                                                                                                                                                                                                                            |
| `/rules`          | the editorial principles the edition follows (`rules.html`), one section and anchor per principle (`rules#<id>`), each with its IRI, classes and properties, and the same statements as JSON-LD in the page. The edition names them from a creation (`principles`, CRM P33 used specific technique) and from an inference that applies one (`applies`, CRMinf J3 applied) |
| `/<id>`           | identifiers of the edition's entities: a version, a copy, a symbol (`symbol_<uuid>`), a feature, an edit, a motivation, a belief. `404.html` sends them on to Roll Desk, which opens at that entity                                                                                                                                                                       |
| `/mpm/`           | the roll's performance reconstructed as Music Performance Markup, exported from MPM Desk                                                                                                                                                                                                                                                                                  |
| `/mpm/<id>`       | identifiers of the reconstruction's calls; `404.html` sends them on to MPM Desk's viewer, which opens at that call                                                                                                                                                                                                                                                        |
| `/schmitz-225/`   | the comparison of TACET's recording of Hans-W. Schmitz's copy with the edition's versions: scripts and derived data, cited by the edition's beliefs about that copy                                                                                                                                                                                                       |
| `/licensee-225/`  | the comparison of Peter Phillips's and Philippe Gourlin's Licensee copies with the edition's versions: scripts and derived data, cited by the edition's beliefs about version L1, the lost state r3 and Gourlin's copy                                                                                                                                                    |
| `/simonton-225/`  | the comparison of the 1962/63 recording from Richard C. Simonton's copy with the edition's versions: scripts and derived data, cited by the edition's beliefs about that copy                                                                                                                                                                                             |
| `/punch-225/`     | the punch, the bridges and the perforator's advance on every copy that exists as a scan, measured against the dating figures of Hagmann's table: scripts and derived data. The corpus behind it, a dated control and Stanford's red rolls, is kept in condon-dates                                                                                                        |

Data of a further project goes into a directory of its own, with an entry in the redirect table of
`404.html` if it has entity paths.

## Identifiers

The identifiers are the edition's `@base`, `https://welte225.org/`, so every `@id` in
`edition.jsonld` resolves to a path here. GitHub Pages serves files only, hence the redirect page for
the entity paths: a machine asking for an entity gets that page with status 404 and a `rel=alternate`
link to the JSON-LD (content negotiation would need a proxy in front of the domain).

An entity is named by its id alone. Since not all ids are UUIDs (a motivation goes by a word), the
redirect page sends on anything shaped like an identifier and lets Roll Desk, which holds the ids, say
where it knows none. The start of an id names the entity as well, eight characters of its UUID at
least (`/19fd4209`, `/symbol_05589b14`), as long as no other id starts the same way; Roll Desk settles
the address on the full id, and its suggested citations give that short form, longer where eight
characters are shared. Links of the older form `copy/<id>` still resolve: both the redirect page and
Roll Desk read it.

## Publishing the edition

`edition.jsonld` is the only copy of the edition. Roll Desk loads it from this repository and bundles
none of its own; the test sample in linked-rolls is a frozen export of an earlier format version, not
the edition. To publish a change, export the edition from Roll Desk and replace the file here.
Identifiers must not change between exports; the format keeps them.

## Versions and citations

The edition states its version (`version`, read as `owl:versionInfo`) and the day that version was
published (`creation.publicationDate`); the first was 1.0. Every push to `main` that changes
`edition.jsonld` releases a version, tagged `v<version>`, so that a cited version names one state of
the file and can be fetched by its name (`.github/workflows/tag-version.yml`):

- A version raised by hand, in Roll Desk's metadata dialog or in the file, together with its date, is
  tagged as it stands. Raise it so for a release that deserves a number of its own.
- A change that keeps a version already tagged is released as the next patch version: the workflow
  raises the last number (1.0 to 1.0.1, 1.0.1 to 1.0.2), sets the publication date to the day, commits
  that as github-actions and tags it (`.github/release-edition.mjs`). It rewrites only those two
  fields, and only in a file written as Roll Desk writes it; otherwise it fails and the version has to
  be raised by hand.

After such a push a local checkout of `main` is one commit behind the remote until it pulls.

Roll Desk's suggested citation, in English and in German, names beside the version the commit whose
file the reader saw: it hashes the bytes it loaded and looks among the latest commits touching
`edition.jsonld` for the one holding exactly those. Where none does, as in the minute before GitHub
Pages serves a new push, the citation names no commit rather than a wrong one. A siglum or a place
along the roll is cited precisely only with that commit; an IRI holds as long as the entity does.

## Places along the roll

Every place the edition gives along the roll, in its notes as in Roll Desk, is a place on the axis:
millimetres of St1's paper, counted from where its scan begins. The file names St1 as
`referenceCopy`.

The file holds each copy's features and tears at the copy's own places, as they were read, and beside
them the alignment that carries them onto the axis: `x_axis = (x + shift) · scale`. The alignment is
found by matching the copy's notes with St1's and records how well it rests (notes matched, residual,
standard error of the scale) and when it was found. A script that reads the file without linked-rolls
has to apply it; `importJsonLd` does in a linked-rolls after 0.62.0 (an older Roll Desk puts the
aligned copies at their own places). What the scales say about the paper (how far each copy has
stretched, how long Licensee and green paper are against red) is worked out from them, not stated.

## Sigla

Identity rests in the IRI. A siglum is not stored: `siglaOf` in linked-rolls reads it off the stemma as
it stands, so it changes when the stemma does. Whoever cites one names the state it belongs to, and
whoever needs precision cites the IRI. Where a note of the edition speaks of a version it holds
`{{<id>}}` rather than a label, and the viewer puts the current siglum there, so the prose never
carries a name the stemma has meanwhile revised.

A version's letter names the reproducing system it is coded for, its number counts the generations
within that system, and an appended number marks a branch that leaves a generation. A transfer starts
the first generation of its own system, which is why the Licensee versions count from one. Where
several transfers enter one system, they count by the generation they derive from. The main line runs
through the child of the same system that carries the most of the stemma, so a generation with a single
child of its system is continued by it. A version no copy shows at first hand is in lowercase, whether
it is reached only through the versions derived from it or a copy is merely said to carry it, so that r3
stands to R3 as a reconstructed state to a witnessed one.

A copy's siglum does not change: two letters for the collection the copy was read in, and a number
counting the copies of the roll held there. A copy is an object rather than a hypothesis, and stays the
same copy whatever the stemma does; only a collection attributed wrongly is corrected.

The sigla as the stemma stands, with the labels used before 16 September 2026:

| Version | System   | Derives from | Formerly | Note                                                    |
| ------- | -------- | ------------ | -------- | ------------------------------------------------------- |
| r1      | T-100    | –            | A        | no copy carries it; the 1963 recording Si1 is said to   |
| R2      | T-100    | r1           | B        |                                                         |
| r3      | T-100    | R2           | B2       | no copy carries it                                      |
| R4      | T-100    | r3           | C        |                                                         |
| R1.1    | T-100    | r1           | A1       |                                                         |
| r5      | T-100    | R4           | C1       | no copy carries it; TACET's recording Sc1 possibly does |
| L1      | Licensee | r3           | D3       |                                                         |
| L2      | Licensee | R4           | D1       |                                                         |
| G1      | T-98     | R4           | D2       |                                                         |

| Copy | Read in                                      | Roll                                     | Formerly    |
| ---- | -------------------------------------------- | ---------------------------------------- | ----------- |
| St1  | Stanford University Archive                  | Condon Roll 47, red T-100                | S1          |
| St2  | Stanford University Archive                  | Condon Roll 48, red T-100                | S2          |
| Wi1  | Marc Widuch                                  | red T-100                                | W           |
| Ch1  | scanned by Spencer Chase, collection unknown | Licensee                                 | C           |
| Bo1  | Peter Both, scanned by Julian Dyer           | green T-98                               | B           |
| Ne1  | Nigel Nettheim, read by Peter Phillips       | Licensee                                 | P, then Ph1 |
| Go1  | Philippe Gourlin, read by Warren Trachtman   | Licensee                                 | G           |
| Sc1  | Hans-W. Schmitz                              | red T-100, known from TACET's recording  | Sc          |
| Si1  | Richard Simonton, now USC Libraries          | red T-100, known from the 1963 recording | Si          |

A motivation's id is a word and keeps the word it was minted with, a misspelling corrected apart. Every
change of a version that derives from another states whether it is musical or technical, by the two
motivations the vocabulary publishes, and reasons are given for musical changes only. An id retired in
a merge of reasons names nothing any more; the history of `edition.jsonld` records which.

## Publishing the reconstruction

`mpm/` holds the four files of an MPM Desk archive, unzipped: the transcription with its recordings
(`transcription.mei`), the work file of transformer calls (`work.json`), the MPM the chain wrote
(`performance.mpm`) and the score it is performed against (`score.msm`); `mpm/index.html` describes
them. The viewer at `mpmdesk.welte225.org` loads them from here and bundles none. To publish a change
made in the editor, replace the files. After a change to the chain, `scripts/recordOutcomes.ts` in
mpm-desk rewrites the last three in a checkout of this repository, and mpm-desk's tests read that
checkout. The front page reads these files too: after a change, run the checks in `hummed/`, which say
what has to be rendered again ([`hummed/README.md`](hummed/README.md#after-a-change)); CI runs them on
every change to `mpm/`.

The transcription's header describes the takes of the roll and the print the score is encoded after
(the first edition, Breitkopf & Härtel 1839), and records as a change that the repeat is written out. A
take, the emulation of one version of the roll that a recording holds, is a manifestation named `take-`
and the version's id, since an `xml:id` must not begin with a digit and a UUID may. Its recording names
it as `#take-<id>`, and the work file's `MakeChoice` prefers a take by that same string. MPM Desk names a
take it imports so, taking the id from the version's IRI, which Roll Desk writes into the MIDI file it
exports.

Every note a take plays names, in the `@corresp` of its `<when>`, the IRI of the symbol of the edition
that sounds it (`https://welte225.org/symbol_<uuid>`), which Roll Desk writes before the note in the
MIDI file; a pedal's `<when>` names the symbols of its steps, and a note of the score the symbol of the
reading the chain took. One step of the sustain pedal at 180 s names a symbol the edition no longer
holds (`symbol_b9d3b596`).

A call of the reconstruction, one fitted curve, frame, pattern or press, has the identifier
`https://welte225.org/mpm/<id>`, its `id` in `work.json` being a UUID the editor mints. A prefix of at
least eight characters names the call as well, as long as no second call shares it. The viewer opens at
the call with what it was fitted to marked, and keeps its own address naming the call selected, so what
is on screen can be cited by copying it. Identifiers must not change between exports. An identifier of
a former segment, a claim that grouped several calls, opens the viewer at its start.

## DNS

At the registrar, the apex needs the A records of GitHub Pages (185.199.108.153, 185.199.109.153,
185.199.110.153, 185.199.111.153) and, optionally, the AAAA records (2606:50c0:8000::153 to
2606:50c0:8003::153). `rolldesk` is a CNAME to `pfefferniels.github.io` and is set as the custom domain
of the roll-desk repository.
