# Supplements

The studies behind the edition's beliefs about single copies and about the dating of the roll: their
scripts and the data they derived. The site loads none of them; the edition cites their files.

| Directory   | Study                                                                                                                       |
| ----------- | --------------------------------------------------------------------------------------------------------------------------- |
| `schmitz/`  | TACET's recording of Hans-W. Schmitz's copy (Sc1), compared with the versions by its dynamics                               |
| `simonton/` | the 1962/63 recording from Richard C. Simonton's copy (Si1), compared with the versions by its dynamics                     |
| `licensee/` | Peter Phillips's and Philippe Gourlin's Licensee copies (Ne1, Go1), compared with the versions by perforations and dynamics |
| `punch/`    | the punch, the bridges and the perforator's advance on every copy that exists as a scan, against Hagmann's dating figures   |

Each directory's `README.md` says what the study asks, what it rests on, what it shows and how to run
it.

## Citing

The edition cites a file of a study by its permalink on GitHub, at the commit that holds the state it
cites (`https://github.com/pfefferniels/welte225.org/blob/<commit>/supplements/…`). Such a link holds
whatever happens to the directory later. Until December 2026 the studies lay at the top of the
repository as `schmitz-225/`, `simonton-225/`, `licensee-225/` and `punch-225/`; the edition's links
from that time name those paths at their commits and still resolve.

## Reading the edition from a script

A place along the roll is in millimetres of St1's paper, counted from where its scan begins; the
edition names St1 as `referenceCopy`. The file keeps each copy's features and tears at the copy's own
places, as they were read, and beside them, in `measurements.alignment`, the alignment that carries
them onto St1's axis, found by matching the copy's notes with St1's:

```
x_axis = (x + shift.horizontal) · scale
```

linked-rolls' `importJsonLd` applies it. A script that reads the JSON itself has to. How far a copy has
stretched, or how long Licensee and green paper run against red, is worked out from the scales; the
file does not state it.

## Sigla in the comparisons

`schmitz/`, `simonton/` and `licensee/` were written before the sigla of 16 September 2026, and their
texts, scripts and data use the labels of that time:

| In the studies | Now                                   |
| -------------- | ------------------------------------- |
| A              | r1                                    |
| A1             | R1.1                                  |
| B              | R2                                    |
| B1             | a layer of St1's own, since dissolved |
| B2             | r3                                    |
| C              | R4                                    |
| C1             | r5                                    |
| D1             | L2                                    |
| D2             | G1                                    |
| D3             | L1                                    |
| Stanford-1     | St1                                   |

## Adding a study

A further study goes into a directory of its own here, named after its subject, with a `README.md`
like the others and an entry in the table above and on `/overview/`. Recordings, scans and other
inputs that are not ours to publish stay out of the repository; the README says where they come from.
