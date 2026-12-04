# Sharing records between workstations

Every workstation keeps its own `hub.sqlite` and always writes there first. When the settings point at a shared server and **Sync records with the server** is on, the hub exchanges records with that server on a timer and after every save. Nothing else is needed: no VPN, no tunnel, no cloud service, no hosting account.

The point of the design is that the shop keeps working when the server does not. A laptop in a mechanical room with no LAN still records time and still writes reports; the records travel the next time the server answers.

## What travels

| Kind | Key | Notes |
| --- | --- | --- |
| Lookups | `domain \| value` | Both lists: service types, quote types, time categories |
| Customers | `id` | Including the customer's own number, its CSD number, its payment terms and the address parts |
| Contacts | `id` | |
| Service calls | `id` | Intake notes, time entries, notes, per-call document names |
| Quotes | `id` | Line items, scope, customer block |

Documents are **not** sent. Their paths point at this computer's disk, so a colleague would get a file name with no file behind it. The record says which files were written; the files themselves stay where they were generated. Share the output folder another way if a colleague needs the PDF itself — the hub does not pretend to move binary files through a database.

Passwords are never stored in a record, and time-entry rates are not sent anywhere except the server you own.

## How conflicts are settled

Last writer wins, compared on `updated_at` to the millisecond. A tie keeps the row that is already local. There are no vector clocks and no merge prompts: for a shop where two people rarely touch the same service call, "the later edit is the record" is predictable, and it is what a person expects when they see the other person's edit arrive.

The consequence is worth naming: if two people edit the same call in the same minute, one edit is lost. The call keeps the other one. The mitigation is procedural, not technical — the person who owns the job is the person who edits it.

## Deletes

Deleting a call or a quote is a hard delete locally, and the database records a tombstone in the `deletions` table. A trigger writes it, so a delete made from any code path is caught, including one made in SQLite by hand. The tombstone travels like a row, so a delete on one workstation deletes the record everywhere on the next exchange.

Re-creating the same number — which is what *Undo* does — clears the tombstone through a revival trigger. A record pulled from a colleague whose number was deleted here is deleted here too, and then pulled back only if that colleague still has it and still edits it.

Renaming a record's number also leaves a tombstone for the old number, so the old number does not come back from another workstation.

## What the exchange does, in order

1. Create the server's tables if they are not there yet (one table per kind, plus a deletions table and a cursors table).
2. For each kind, oldest first: read the rows changed here since the last successful push, write them to the server, and remember the newest row pushed. Then read the server's rows changed since the last successful pull and apply them locally.
3. Leave the pull cursor where it was if the push failed, and the push cursor where it was if the pull failed. The next exchange picks up from the same place — a failed exchange costs time, not data.

Rows travel as JSON. The server carries one table per kind (`fc_calls`, `fc_customers`, `fc_contacts`, `fc_quotes`, `fc_lookups`) with an `id`, an `updated_at`, a `deleted` flag and a `payload` column holding the record. That is deliberate: the server needs no schema of its own, and the same statements work against SQL Server and PostgreSQL.

## Running it

Sync happens on the timer set in Setup (*Sync every … seconds*, 15 to 3600, default 60), five seconds after the hub starts, and after a save or a delete. While the server is unreachable the exchange fails quietly, the timer keeps running, and the Setup tab's last-exchange line says what happened last.

**Sync now** under the database section runs one exchange immediately and prints the result — "26 record(s) went out, 26 came in", or the reason it could not.

The practical check, with two workstations, is to create a record on one and press *Sync now* on both: the record appears on the other. A record edited on one side shows the newer text on the other after the next exchange, and a record deleted on one side is gone from both.

## Limitations worth knowing

- The exchange is a full-row push of what changed, not a field-level merge. Two people editing different fields of the same call still resolve last-writer-wins on the whole row.
- The server must be reachable by name as a client tool reaches it: `sqlcmd` or `psql` must already connect from that machine, with the same server, database and account the Setup tab was tested with.
- The hub does not host the database and does not install a driver. If `sqlcmd` is missing, the test says so.