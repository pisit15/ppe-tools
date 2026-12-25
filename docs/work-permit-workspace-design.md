# Work Permit screens

Redesigned 25 Dec 2026. The first screen answers two questions: what is waiting for me, and what is going on in the plant today. Everything else is one step away.

## Screens and addresses

`/permit?company_id=amt` plus one of:

| Address | Screen | Component |
|---|---|---|
| (nothing) | Today: waiting for you, people to chase, status counts, board by area and time | `PermitHome` |
| `&view=all` | Every permit: search, status, sort, 30 per page | `PermitList` |
| `&view=new&step=` | Request form, one step per screen | `PermitEditor`, `FormStep` |
| `&id=` | One permit: what to read, and the one thing to do next | `PermitView`, `PermitContent` |
| `&view=setup` | Four preparation steps, managers only | `PermitSetup`, `TemplateManager` |

`PermitApp` signs in and loads what all screens share for one company. `PermitWorkspace` owns the address, the board, the draft and the messages; it is remounted when the company changes, so answers for the previous company cannot appear.

## Rules that are easy to break

- **Hazards.** The requester ticks what is present, then confirms the rest in one tap. Until that tap they are unanswered, never "no". A control that is not ticked is stored as "not used" and shown to the approver.
- **One list of what is missing.** `permitIssues()` in `src/lib/permit/readiness.ts` serves the form and the server. Do not add a rule to only one of them.
- **Status and turn.** `codeOf()` and `turnOf()` in `src/lib/permit/board.ts` decide what is shown and whose turn it is. The database builds the same row in `wp_permit_row()`; `tests/permit-api.test.cjs` compares the two.
- **Signatures.** The drawing may be remembered on the signer's own device and is removed on sign-out. The confirmation is never remembered, and starts again when the permit changes while it is open.
- **Two accounts, one person.** Many people have a company account from eashe.org and a personal EA SHE Tools account under the same name; the password they type decides which one they are in. `src/lib/permit/people.ts` tells them apart on screen, and "somebody else has to sign" is checked by person, not by account.
- **Drafts.** Kept on the device at every change; the server gets a copy when the requester changes step, attaches a file or leaves, because each stored version is an audit event. A copy never replaces a request that has not been stored.
- **Copies.** Answers from another edition of a form are never carried over as safety decisions, and a copy asks for the hazards again.
- **Privacy.** Requester accounts read their own permits only. Clash warnings give them the time and kind of work; contractor accounts do not get the job title.
- Server authorization, signature requirements and the approval order are unchanged by the redesign. The page only hides what the server would refuse.

## Paper

AMT permits print on the original PDF (`src/lib/permit/pdf.ts`); layouts and source checksums are unchanged. Permits on other forms print `PermitPrint`: every answer, signature and event, full dates, a warning when the paper is not permission to work, and a QR code to the current status.

AHS-003 and AHS-004 use the tick-box edition (`layoutVersion` amt-2026-11-v2). Drafts made on an older edition open on the active one: common job text is kept, safety answers start blank, and the server archives the earlier document in the same edit event.

## Style

`src/app/permit/permit.css`, all classes prefixed `wp-`, colours from the VIZ palette with darker shades for text so that contrast stays above 4.5:1. Controls are at least 44px high in the action areas and text fields use 16px on phones, so the page does not zoom.

## Verification

Use the isolated emulator; never deploy the locally built test output because it contains test-only environment values.

```bash
node --test tests/permit*.test.cjs tests/amt-forms.test.cjs
node tests/permit-build.cjs
PERMIT_TEST_PRODUCTION=1 npx playwright test --config playwright.permit.config.cjs
```

`permit-api` runs the real route handler on a real PostgreSQL (PGlite) with the production id types: rights, companies, numbers, search, clashes, visits. `permit-draft` covers the form rules. `permit-flow` takes one job from an empty company to a closed permit, and `permit-paths` covers returns, project work, two people at once, lost connections, another company's own form, late answers and small phones; both run on a computer and a phone.
