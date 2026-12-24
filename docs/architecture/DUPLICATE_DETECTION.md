# Village Identity and Duplicate Detection

Code: `services/backend/src/villages/identity/` (normalisation and phonetic key) and `village-duplicate.service.ts` (candidate search).

## 1. Normalisation (Level 1 keys)

Applied to the village name, district, and mandal:

1. Unicode NFKC, then lower-case.
2. Replace punctuation and symbols (`. , ' " - _ ( ) / \ & #` and so on) with spaces. Letters, combining marks, and digits are kept, so Telugu, Kannada, and Hindi script survive.
3. Collapse whitespace and trim.
4. Drop generic tokens: for names, `village, vill, gram, grama, (v)`; for districts, `district, dist, zilla`; for mandals, `mandal, mandalam, taluk, taluka, tehsil, tahsil, block`.
5. The **key** is the result with all spaces removed, so "Kotha Palli" and "Kothapalli" give the same key `kothapalli`.

State is not free text. It is a code from the fixed list of 36 Indian states and UTs (for example `TG`, `AP`). District and mandal are not free text either: they are Local Government Directory (LGD) codes picked from lists, and the server stores the official names. So the same place always produces the same district and mandal keys.

**Identity** = `(name_key, state_code, district_key, mandal_key)`. A partial unique index enforces it across live villages, so two simultaneous registrations cannot both succeed.

## 2. Phonetic key (Level 2)

For Latin-script names, the key is rewritten to absorb common Indic transliteration variants:

* Settlement suffixes are canonicalised at the end of the name: `puram|pura|pur|poor|pore → pur`, `palli|palle|pally|pali|palle → pali`, `halli|hally → hali`, `peta|pet|pete|pettai → pet`, `gudem|gudam|guda → gud`, `nagaram|nagar|nagara → nagar`, `wada|vada → vad`, `padu|paadu → pad`.
* Aspirate digraphs are collapsed: `th→t, dh→d, kh→k, gh→g, bh→b, ph→p, jh→j, ch→c, sh→s`.
* Other rewrites: `w→v, z→j, q→k, x→ks`, long vowels `aa→a, ee→i, ii→i, oo→u, uu→u`, and doubled consonants become single.

Examples: `Kothapalli` → `kotapali`, `Kotapalli` → `kotapali` (identical). `Rampur` → `rampur`, `Ramapuram` → `ramapur` (trigram similarity 0.5, Levenshtein 1).

Non-Latin names use the plain key (transliteration is a future improvement; see the Phase 1 report).

## 3. Candidate search

Candidates come only from live villages (`PENDING_REVIEW`, `ACTIVE`, `SUSPENDED`), within one of two scopes:

* **Same mandal:** same `state_code + district_key + mandal_key`.
* **Nearby:** both villages have GPS and the haversine distance is ≤ `duplicate.gpsRadiusKm` (default 5 km, configurable by a Platform Admin). This scope catches records filed under an old or new district after administrative reorganisation (for example, Telangana's 2016 redistricting).

For each village in scope:

```
nameScore = max( similarity(name_key), similarity(name_phonetic),
                 phonetic keys equal ? 0.95 : 0,
                 levenshtein(name_phonetic) ≤ 1 and length ≥ 5 ? 0.8 : 0 )
candidate if nameScore ≥ duplicate.nameSimilarityThreshold (default 0.45)
```

Reasons returned: `SAME_MANDAL`, `NEARBY_GPS`, `SIMILAR_NAME`, `PHONETIC_MATCH`. GPS proximity alone never makes a candidate; it is only supporting evidence that ranks results higher.

## 4. Registration outcomes

| Situation | HTTP | Outcome recorded | Result |
|---|---|---|---|
| Exact identity match | 409 `VILLAGE_EXACT_DUPLICATE` | BLOCKED_EXACT_DUPLICATE | Existing village's public details and actions: request membership, request admin access, report an ownership issue |
| Similar candidates, user has not confirmed | 409 `VILLAGE_POSSIBLE_DUPLICATE` | WARNED_POSSIBLE_DUPLICATE | Candidate list with scores and reasons. Not blocked |
| Similar candidates, user confirms `confirmNotDuplicate: true` | 201 | SUBMITTED_FOR_REVIEW | Village created as `PENDING_REVIEW`; candidates stored as OPEN for the Platform Admin |
| No candidates | 201 | CREATED | Village `ACTIVE`, creator is OWNER |

The client can call `GET /villages/duplicate-check` before submitting, to show warnings early. `POST /villages` always re-checks on the server.

## 5. Admin resolution

`POST /admin/village-reviews/:villageId/resolve`:

* `APPROVE`: the village becomes ACTIVE and its open candidates become NOT_DUPLICATE.
* `REJECT_AS_DUPLICATE` (with `duplicateOfVillageId`): the village becomes REJECTED_DUPLICATE, its admin rows are revoked, the chosen candidate becomes CONFIRMED_DUPLICATE, and the requester can then request membership in the original village.

## 6. Production validation

Thresholds are stored in `application_settings`, so they can be tuned without a deploy. Before production (PRD §4.4 L3), validate them against real data. The recommended source is the Government of India **Local Government Directory (LGD)** village master list. District and mandal already use LGD codes.
