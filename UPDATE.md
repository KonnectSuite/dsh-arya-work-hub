# Upgrading to 0.4.2

2026-12-16. Plugin `@aryacode/dsh-arya-work-hub`. Latest release: **v0.4.2** (tag `v0.4.2`).

**0.4.2 changes no behaviour.** It is the AryaCode 0.3.0-rc.2 compatibility release:
`engines.dsh` admits `0.3.0-rc.2`, and the Host PDF converter is taken as `officeKit` where
0.3.0 no longer exposes `officeToPdf`, so DOCX to PDF works on both hosts. Install line:
`github:KonnectSuite/dsh-arya-work-hub#v0.4.2`.

---

## Upgrading to 0.4.1 (history)

2026-12-04. The latest release at the time was **v0.4.1** (tag `v0.4.1`).

## Short version

**0.4.1 changes no behaviour.** It is a data-hygiene release: the code, the
settings keys, the record shapes and the HTTP routes are identical to 0.4.0, and
no record is read or written differently. Update for the housekeeping, not for a
new feature.

**If a machine is still on 0.3.x, update every workstation before any of them
writes.** A 0.3.4 machine knows none of the 0.4.x record shapes: it would push
calls carrying a machine name and a caller as plain text, and pull rows whose
links it does not understand.

## Who needs to do what

| Where you are | What to do |
| --- | --- |
| 0.4.0, dependency tracks `main` | Nothing to type. The marketplace reads `main`'s `package.json`, sees `0.4.1`, and offers the update row. Click **Update**. |
| 0.4.0, dependency pinned to a tag | Re-point the pin at `#v0.4.1` and reinstall. |
| 0.3.x | Update **before** the machine writes anything, then let the store migrate on first open (see below). |
| New install | `pnpm add github:KonnectSuite/dsh-arya-work-hub#v0.4.1`, add `@aryacode/dsh-arya-work-hub` to `dsh.profile.bundles`, restart AryaCode. |

The floating `github:KonnectSuite/dsh-arya-work-hub` spec tracks `main`. The
marketplace compares the version it finds there against the version installed;
it does not read a tag or a release, so a version bump on `main` is what it
detects.

## The store migrates once, on first open

`0.4.0` added one table (machines) and one link column (a call's machine), so the
schema goes **5 to 6**. An installed database migrates itself the first time the
plugin opens it, filling the new address parts from the single address line it
already had and leaving records it cannot prove alone.

Two consequences worth knowing:

- **Back up `~/.dsh-fromconnect` before the first start after upgrading.** The
  migration rewrites `data/hub.sqlite` in place. A copy taken while the plugin is
  closed is a real rollback point.
- **Do not let a mixed fleet sync.** Bring every workstation to 0.4.x first; the
  store migration is the point at which old and new record shapes stop
  understanding each other.

## Where 0.4.1 came from, and why v0.4.0 is not on GitHub

`0.4.1` is the 0.4.0 code with the example names and internal identifiers in the
source comments, the tests and one internal findings note replaced by invented
placeholders. Nothing in the running plugin reads those strings. The full
description is in [CHANGELOG.md](CHANGELOG.md).

Because of that work, the **`v0.4.0` tag and its release were withdrawn** from
GitHub on 2026-12-04, and `v0.4.1` is the release marked Latest. Nothing in a
running install depends on that tag existing, but a *pin* to it will now fail to
resolve: if a machine's manifest says `#v0.4.0`, change it to `#v0.4.1`. The
`0.3.x` tags are untouched.

## For anyone coming from 0.3.x: what 0.4.0 added

- A customer's CSD number, payment terms and structured address have fields of
  their own instead of sitting in *Short name* and *Notes*.
- Searching the customer register finds a CSD number.
- A visit can be entered as a date and two clock times, or as plain hours.
- A machine is a record filed under its customer, with its own service history.
- Every date in the hub is a real date control; none is free text.
- Contact and Caller both pick from the selected customer's people and store a
  link to the person, not typed text.
- Record pickers are bounded dropdowns with their own scroll and **Add new**
  pinned outside it.

## Not in this release

No new features, no schema change of its own, no change to the templates, and
nothing published to npm. Install from the git tag, as before.