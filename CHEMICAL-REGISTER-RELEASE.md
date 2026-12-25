# Chemical register redesign

`/chemical` is rebuilt around three jobs: find a substance, see what to do with it, fill in what is missing. No migration, no new environment variable, no change to existing records.

## What changed for users

- One line per substance (55 px instead of about 145). Pictograms with counts are the filter; several pressed together mean "has all of these". Search also covers ingredients and says which one matched.
- Clicking a row opens a detail panel beside the list (a full-screen sheet on a phone): hazards, what to do for each kind of incident, PPE, storage partners, ingredients, legal lists, SDS history. Label, poster, form, legal page, demo and removal live there instead of in every row.
- "ยังขาด" chips count what each record lacks. Pressing one puts a single input in every row; Enter saves and goes on. Rows stay in place while they are filled in.
- Ticking rows assigns a storage area to all of them, warns about classes that must be kept apart (existing 23 × 23 table), and prints their labels in one PDF.
- Changes that affect several records, removal and demo moves can be undone from the notice. No browser dialogs.
- The address bar holds search, filters, order and open substance. The form, label and poster pages return to the list as it was left.
- "Not hazardous" is said only where the SDS signal word is "none". A record without hazard data, first aid or PPE says that it has none and points to the SDS.
- If an SDS tells the reader to induce vomiting and the substance is flammable, corrosive or fatal in the airways (H304), a warning to call the poison centre first is shown above the text (GHS gives H304 and H314 the statement P331 "Do NOT induce vomiting"). The SDS text itself is not changed.
- Choosing another company works again after the page was opened or refreshed with `?company_id=` in the address; see below.

## API

- `GET /api/chemical/substances?view=register`: list rows only (no long text, no SDS address), complete beyond 1,000 rows, plus `demo_count`. The previous response without `view` is unchanged.
- `GET …?view=labels&ids=`: label fields and the last saved label for up to 200 substances of one company.
- `PUT /api/chemical/substances`: storage area for up to 500 substances of one company. Records changed since they were loaded are left alone and returned in `conflicts`.
- `PUT …/[id]` accepts `restore: true`; `DELETE` returns `updated_at` for it. `GET /api/chemical/legal?counts=1` returns counts only.
- A new SDS date outside 1950 … next year is refused, with the Christian year suggested for a Buddhist one. Records that already have such a date can still be edited.

## Address bar and Next 16.2

In a production build Next 16.2 keeps the query of the first page load as the address of a static page. After opening `/chemical?company_id=aab`, choosing another company or returning from the form landed on AAB again; `next dev` does not show it. `src/components/ExactAddress.tsx` puts the address right and is used by the chemical module only. The PPE menu also changes the company through the router and has the same fault. Next 16.3 fixed it; the file can go when the project moves there.

## Shared code

- `src/lib/chemical/register.ts` holds every rule as pure functions, used by the page, the API and the tests. The label rule of the list is the same function as on the label page.
- `src/components/ui/SearchableDropdown.tsx`: options may carry a `tag` (a coloured code before the label) and `keywords` (more words that find it). Both are optional; the SHE data center is unchanged.
- `ghs.ts` gained short Thai wording for H and P statements that supplier SDS use and the dictionary lacked (H303, H305, H313, H316, H320, H333, H401, H402, lettered H350/H360/H361; P203, P282, P283, P285, P306–P309, P315–P320, P322, P336, P341, P350, P354, P360, P364). They print on labels: have a safety officer read them. P320 and P322 still ask for the supplier's own words.
- `public/ghs/icon/` holds 128 px copies of the pictograms for screens. Labels and posters keep the originals.
- The local test database now includes `20261030120000_chem_settings_audit.sql`, which the settings API already needed.

## Checks

```
npm run test:chemical          # rules and database, 44 tests
npm run test:chemical:e2e      # browser and API journeys on `next dev`
CHEMICAL_PREVIEW=start npm run test:chemical:e2e   # the same on a production build made with the variables in tests/chemical-preview.cjs
npx tsc --noEmit && npm run build
node tests/chemical-document-code-deployed.cjs https://tools.eashe.org   # after release: compiled client with stand-in data, no customer writes
```
