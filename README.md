# welte225.org

The site of Welte-Mignon roll 225, Alfred Grünfeld playing Schumann's _Träumerei_ (1905), on which the
dissertation _Grünfelds Geist_ demonstrates its projects: the roll as the front page, the edition of the
roll, the reconstruction of its performance and the studies behind them. GitHub Pages serves this
repository as it is.

## Layout

| Path             | Content                                                                                                                                      |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.html`     | the front page: the reconstruction as a piano roll with its ideas, played with a pianist's inner voice humming along                         |
| `hummed/`        | the front page's code and data, and the research behind its voice ([`hummed/README.md`](hummed/README.md))                                   |
| `edition.jsonld` | the edition of the roll in the Roll Edition Format, exported from Roll Desk                                                                  |
| `rules.html`     | the editorial principles the edition follows, served as `/rules`, one section and anchor per principle                                       |
| `mpm/`           | the reconstruction of the roll's performance as Music Performance Markup, saved by MPM Desk                                                  |
| `overview/`      | the projects of the dissertation, the data, the identifiers                                                                                  |
| `supplements/`   | the studies that the edition's beliefs about single copies and about dating cite: scripts and derived data ([README](supplements/README.md)) |
| `404.html`       | sends the identifiers of the edition and of the reconstruction on to Roll Desk and MPM Desk                                                  |
| `.github/`       | the checks of the front page, and the release of the edition                                                                                 |

## Addresses

The edition's `@base` is `https://welte225.org/`, so the IRI of every entity in `edition.jsonld` is a
path here: `/<id>`, a symbol `/symbol_<uuid>`, a principle `/rules#<id>`. A call of the reconstruction
is `/mpm/<id>`. GitHub Pages serves files only, so these paths reach `404.html`, which opens Roll Desk
or MPM Desk's viewer at the entity. It sends on anything shaped like an identifier, since not every id
is a UUID (a motivation goes by a word), and leaves it to Roll Desk to say where it knows none. A
machine asking for an entity gets that page with status 404 and a `rel=alternate` link to the JSON-LD.
A UUID's first eight characters name the entity as well, as long as no other id starts the same way.

A file or directory that exists is served before `404.html` is reached, so every name at the top of the
repository hides an entity of that id. Add nothing there that could be one; a further study goes into
`supplements/`.

These addresses are cited by the edition, the dissertation and the two desks, and do not move: `/`,
`/edition.jsonld`, `/rules`, `/mpm/` and its four files, `/overview/`. The dissertation also cites
`hummed/` on GitHub.

## Publishing the edition

`edition.jsonld` is the only copy of the edition; Roll Desk loads it from here and bundles none. To
publish a change, export the edition from Roll Desk and replace the file. Identifiers must not change
between exports.

Every push to `main` that changes the file releases a version, tagged `v<version>`, so that a cited
version names one state of the file (`.github/workflows/tag-version.yml`):

- A version raised by hand, in Roll Desk's metadata dialog or in the file, together with its
  publication date, is tagged as it stands. Raise it so for a release that deserves a number of its own.
- Otherwise the workflow raises the patch number (1.0 to 1.0.1), sets the publication date to the day,
  commits that as github-actions and tags it (`.github/release-edition.mjs`). It rewrites only those two
  fields, and only in a file written as Roll Desk writes it; otherwise it fails and the version has to be
  raised by hand.

After such a push a local checkout of `main` is one commit behind until it pulls.

## Publishing the reconstruction

`mpm/` holds the four files of an MPM Desk archive, unzipped: `transcription.mei`, `work.json`,
`performance.mpm` and `score.msm`, described in `mpm/index.html`. The viewer at `mpmdesk.welte225.org`
loads them from here and bundles none. To publish a change made in the editor, replace the files; the
calls' identifiers must not change between exports.

After a change to the chain, `scripts/recordOutcomes.ts` in mpm-desk rewrites the last three in a
checkout of this repository, and mpm-desk's tests read that checkout. The front page reads these files
too: after a change, run the checks in `hummed/`, which say what has to be rendered again
([`hummed/README.md`](hummed/README.md#after-a-change)). CI runs them on every change to `mpm/`.

## The front page

`index.html` sets `<base href="/hummed/">` and loads its code and data from there. Its bundles are
committed, since Pages serves the repository as it is. Building, testing and serving it locally are
described in [`hummed/README.md`](hummed/README.md).

## Hosting

GitHub Pages serves `main` from the root under the custom domain in `CNAME`. Cloudflare holds the zone:

- the apex: the A records of GitHub Pages (185.199.108.153 to 185.199.111.153), optionally the AAAA
  records (2606:50c0:8000::153 to 2606:50c0:8003::153)
- `rolldesk` and `mpmdesk`: CNAMEs to `pfefferniels.github.io`, each the custom domain of its
  repository (roll-desk, mpm-desk)
- `anz`: Welte Ads, proxied by Cloudflare

## Licence

The texts and data are CC BY 4.0 (`LICENSE`). The front page's code is GPL-3.0-only; its licences are
listed in [`hummed/README.md`](hummed/README.md#licences).
