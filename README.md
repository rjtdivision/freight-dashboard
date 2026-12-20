# Freight Register Dashboard — Railway Outward Freight Register

Railway **FOIS Outward Freight Register** (monthly CSV) ke liye web dashboard.

- **Har mahine ki CSV upload** (admin only) → data Supabase Postgres me save
- **Sab staff** login karke report dekh sakta hai, filter kar sakta hai, columns choose kar sakta hai, Excel / PDF / CSV download kar sakta hai
- **Columns kabhi fix nahi** — naye charge codes (`OTHER CHARGE <CODE>` / `REBATE <CODE>`) naye mahine ki file me aayein to app unhe khud pehchan leta hai, koi `ALTER TABLE` / code change nahi
- **Flat data** — Excel / CSV export pivot-friendly (har RR ek row, koi subtotal row nahi). Screen aur PDF me total row sirf display ke liye hai
- **PDF me sirf wahi columns** jo aapne select kiye hain (A4 / A3 landscape, auto)
- **DB templates** — columns + filters ka saved report (personal ya admin ke liye shared)
- Static site **GitHub Pages** par, database + login **Supabase** (free tier) par

```
freight-dashboard/
├── index.html                  # single page app
├── styles.css                  # design + print/PDF CSS
├── config.js                   # Supabase URL + anon key (yahan bharein)
├── core.js                     # CSV parser + header mapping (pure JS)
├── app.js                      # login, filters, table, exports
├── admin.js                    # column picker, templates, upload, months
├── supabase/
│   ├── 01_schema.sql           # tables, indexes, view
│   ├── 02_rls.sql              # users/roles, RLS, security, keepalive RPC
│   ├── 03_import.sql           # import / delete RPCs (admin only)
│   └── 04_seed.sql             # charge codes + 46 columns registry
├── .github/workflows/keepalive.yml   # Supabase free project ko pause hone se bachata hai
└── README.md
```

> Ye poora folder public repo me daalna safe hai. Browser me sirf **anon (public) key** jaati hai; data security Postgres **Row Level Security (RLS)** se hoti hai, key se nahi. **`service_role` key kahin bhi (config.js / GitHub) mat daalna.**

---

## PART 1 — Supabase setup (database + login) — ek baar, ~10 minute

### 1.1 Project banao
1. [supabase.com](https://supabase.com) → **Start your project** → GitHub se login → **New project**
2. Name: `freight-dashboard` (kuch bhi), **Database Password** likhkar safe rakhein, Region: **South Asia (Mumbai)** ya **Southeast Asia (Singapore)**
3. **Create new project** → 1–2 minute wait

### 1.2 Chaar SQL files chalayein (isi order me)
Left sidebar → **SQL Editor** → **New query** → file ka poora content paste karein → **Run** (Ctrl+Enter).

| Order | File | Kya banata hai |
|---|---|---|
| 1 | `supabase/01_schema.sql` | tables, indexes, `v_freight_registers` view |
| 2 | `supabase/02_rls.sql` | `app_users`, roles, RLS policies, grants, keepalive RPC |
| 3 | `supabase/03_import.sql` | `import_freight_batch` + `delete_freight_batch` RPC |
| 4 | `supabase/04_seed.sql` | charge categories, 21 charge codes, 46 column registry rows |

Har baar **"Success. No rows returned"** aana chahiye. (Inhe dobara chalane par bhi kuch kharab nahi hota — idempotent hain.)

### 1.3 Admin user banao (`rjtdivision@gmail.com`)
1. Left sidebar → **Authentication** → **Users** → **Add user** → **Create new user**
2. Email: `rjtdivision@gmail.com`, apna strong **password** banayein
3. **"Auto Confirm User"** wala checkbox zaroor tick karein → **Create user**
4. User list me us user par click karke **User UID** (UUID, jaise `8f3c...`) copy karein
5. **SQL Editor** → New query → ye chalayein (UUID apna paste karein):

```sql
insert into public.app_users (user_id, email, role)
values ('<PASTE-UUID>', 'rjtdivision@gmail.com', 'admin')
on conflict (user_id) do update set role = 'admin', is_active = true;
```

### 1.4 Staff users add karna (jitne bhi log dekhenge)
Har staff ke liye:
1. **Authentication → Users → Add user → Create new user** → email + password → **Auto Confirm User** tick → Create
2. Us user ka **UID** copy karein
3. **SQL Editor** me:

```sql
insert into public.app_users (user_id, email)
values ('<STAFF-UUID>', 'staff@example.com');
```

(`role` default `viewer` hai — sirf dekh sakta hai, upload nahi kar sakta.)

- **Access hatana ho:** `update public.app_users set is_active = false where email = 'staff@example.com';`
- **Password bhool gaye:** Supabase Dashboard → Authentication → Users → us user par click → password reset / naya password set karne ka option use karein.

### 1.5 Public signup band karein (zaroori)
**Authentication** → **Sign In / Providers** (ya **Providers → Email**) → **"Allow new users to sign up"** ko **OFF** karein → Save.
Iske baad naya account sirf aap dashboard se bana sakte hain. Upar ke `app_users` whitelist ke bina koi login karke kuch dekh bhi nahi sakta.

### 1.6 URL aur anon key copy karein
- **Project URL:** Project Settings (gear icon) → **Data API** → *Project URL* (jaise `https://abcdefgh.supabase.co`)
- **anon / public key:** Project Settings → **API Keys** → **anon / public** key copy karein
  (Purane dashboard me: Project Settings → **API** → Project API keys → `anon` `public`)

### 1.7 App me details kaise pahunchein (2 tareeke)
- **Tareeka A (recommended — sab ke liye ek baar):** `config.js` file kholkar `url` aur `key` me paste karein, phir GitHub par upload karein:
  ```js
  window.FREIGHT_CONFIG = {
    url: 'https://abcdefgh.supabase.co',
    key: 'eyJhbGciOiJIUzI1NiIsInR5cCI6...'
  };
  ```
- **Tareeka B (bina file badle):** site khulne par pehli baar "Supabase Project URL / anon key" ka screen aayega → paste karein → **Save & Continue**. Ye usi browser me yaad rehta hai. Baad me badalna ho to login screen ke neeche **"Supabase connection setup"** link.

---

## PART 2 — GitHub Pages par site live karna — ek baar, ~10 minute

1. [github.com](https://github.com) par login karein → top-right **+** → **New repository**
2. Repository name: **`freight-dashboard`** → **Public** → **Create repository**
3. Files upload karein:
   - Page par **"uploading an existing file"** link → `freight-dashboard` folder se ye files drag karein:
     `index.html`, `styles.css`, `config.js`, `core.js`, `app.js`, `admin.js`, `README.md`, aur `supabase` folder (chaar `.sql` files) → **Commit changes**
   - Phir **Add file → Create new file** → filename: `.github/workflows/keepalive.yml` → is repo ki `.github/workflows/keepalive.yml` file ka content paste karein → **Commit changes**
   - (Aasan tareeka: **GitHub Desktop** me folder add karke ek saath push kar dein — hidden `.github` folder bhi chala jayega.)
4. Repo → **Settings** → left me **Pages** → **Build and deployment**:
   - Source: **Deploy from a branch**
   - Branch: **main** + **/ (root)** → **Save**
5. 1–2 minute wait karke page refresh karein — upar URL dikhega:
   **`https://<apna-github-username>.github.io/freight-dashboard/`**

Bas! Yahoo address kholkar admin email/password se login karein.

### 2.1 Keepalive (Supabase free project 7 din inactivity me pause hota hai)
1. Repo → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**
   - `SUPABASE_URL` = `https://abcdefgh.supabase.co`
   - `SUPABASE_ANON_KEY` = apni anon public key
2. Repo → **Actions** tab → **"Supabase keepalive"** → **Run workflow** → ek baar manually chala kar dekhein (green tick aana chahiye)
3. Ye har **Monday aur Thursday** apne aap chalega aur database me halki activity karega.
   *Note:* GitHub 60 din tak repo me koi activity na ho to scheduled workflow band kar deta hai — aisa ho to Actions tab me **"Enable workflow"** dabayein (ya koi bhi chhota commit kar dein). Phir bhi project pause ho jaye to Supabase Dashboard se **Restore/Unpause** kar sakte hain.

---

## Roz ka istemaal

### Admin — naya mahina upload karna
1. Login → **Upload CSV** tab
2. FOIS **Outward Freight Register** CSV (jaise `MisOwtdFrgtRgtr.csv`) drag-drop ya **Choose CSV file**
3. Preview check karein: Division, Period, RR rows, charge items, kitne `TOTAL` rows skip honge, aur GRAND TOTAL se match
4. **Import karein** → totals GRAND TOTAL se verify hote hain:
   - Sab match → green "Import successful ✓"
   - Kuch mismatch (jaise koi row adhoori) → import phir bhi hota hai par warnings dikhti hain
   - Koi technical error → **kuch bhi save nahi hota** (poora rollback)
5. **Months** tab me imported months ki list; galat file ho to **Delete** (admin only)

- **Correction file:** usi month/division/paid type/data basis ki nayi file dobara upload kar dein — purana import apne aap **replace** ho jata hai.
- **Same content wali file dusri division me:** error aayega ("Ye hi file pehle se ... me import hai") — pehle purana delete karein ya sahi file upload karein.

### Sab staff — report dekhna aur download karna
1. Login → **Report** tab
2. **Filters:** Month, Division, RR Date from/to, From/To station, Commodity, Consignee, Payment mode, Final freight min/max, aur Search (RR no, commodity, station, consignee, invoice, ePayment ID)
3. Summary cards filter ke hisaab se turant totals dikhate hain (records, weight, basic, other charges, rebate, total freight, GST, final freight)
4. **Columns** button → left se columns tick karein, right me drag karke order badlein → **Apply columns**
   - Naya charge code pehli baar aaye to list me **NEW** badge ke saath dikhega
   - Aapki column choice aapke browser me yaad rehti hai
5. **Templates** button → current columns + filters ko naam dekar save karein (personal). Admin **Shared** tick kare to sab staff ko dikhega. Saved template "Load" karte hi wahi report ban jaati hai.
6. Column header par click → sort (▲/▼)
7. **Exports:**
   - **Excel** → flat sheet (header row 1, har RR ek row, autofilter, real numbers/dates) — pivot ke liye ready
   - **PDF** → browser print dialog khulega → "Save as PDF" / printer. Isme **sirf selected columns** aate hain, upar title/division/period/records/filters, neeche TOTAL row. 15+ columns par A3 landscape, kam par A4 landscape
   - **CSV** → flat CSV (selected columns), Excel me seedha khulti hai
8. **Months** tab → sab imported months ki list (staff ke liye read-only)

---

## Naye charge codes / badalti columns
- File me `OTHER CHARGE XYZ` ya `REBATE XYZ` jaisa naya column aaya to import ke waqt wo item apne aap save hota hai aur `freight_charge_codes` me naya code jud jata hai (`is_active = false` → picker me **NEW** badge)
- Koi DDL / `ALTER TABLE` / code deploy nahi chahiye
- Label sundar karna ho to SQL Editor me:
  ```sql
  update public.freight_charge_codes set label = 'Development Charge', is_active = true
   where category = 'other_charge' and code = 'DPCN';
  ```
- File me aisa column jo schema nahi jaanta, wo `raw_payload` (audit copy) me safe rehta hai — dashboard usse select nahi karta, par data kabhi khota nahi

---

## Security (kaun kya kar sakta hai)
| | Anon (bina login) | Staff (`viewer`) | Admin |
|---|---|---|---|
| Data padhna | ❌ | ✅ | ✅ |
| Upload / delete month | ❌ | ❌ | ✅ (RPC se) |
| Tables me direct likhna | ❌ | ❌ | ❌ (koi write policy nahi) |
| Templates | ❌ | apne + shared padhe, apne bana/badle | sab |
| `raw_payload` dekhna | ❌ | ❌ (view me nahi hai) | ❌ (view me nahi hai) |

- `app_users` me row nahi = login ke baad bhi kuch nahi dikhega
- Upload/delete sirf `SECURITY DEFINER` RPC se, andar `is_admin()` check hota hai
- Admin uploads atomic hain (poora import ek transaction)
- Natural key: `(dvsn, rr_number, rr_date)` — koi duplicate RR row nahi

---

## Problem ho to (Troubleshooting)

| Dikhta kya hai | Kya karein |
|---|---|
| Pehli baar "Supabase Project URL" ka screen | Normal hai — `config.js` khaali hai. URL + anon key paste karein (Step 1.7) |
| "Email ya password galat hai" | Email/password check karein; user Supabase → Authentication → Users me hai? |
| "Email confirm nahi hua" | Dashboard → Authentication → Users → user → confirm, ya naya user "Auto Confirm User" tick karke banayein |
| "Is account ko access nahi hai" | Us user ka `app_users` row missing hai — Step 1.3 / 1.4 wali insert chalayein, phir dobara login |
| "Data load fail: permission denied ..." | Chaar SQL files order me poori chali hain? Khaas kar `02_rls.sql` |
| "Sirf admin data import kar sakta hai" | Ye account admin nahi hai — `app_users` me `role = 'admin'` karein |
| "Header row nahi mila (jis row me RR NUMBER column ho)" | Ye FOIS Outward Freight Register CSV nahi hai, ya galat file hai |
| "File ke header block se Division / From Date / To Date nahi mile" | File ki line 2 me `[ Dvsn: ..., From Date: ..., To Date: ... ]` hona chahiye |
| Excel par "Excel library load nahi hui" | Internet/CDN block hai — page reload karein; ad-blocker band karein |
| PDF me columns nahi dikh rahe / sab dikh rahe hain | PDF me wahi columns aate hain jo **Columns** me selected hain. Print dialog me margins "Default" rakhein |
| Site khulti hi nahi / "connection nahi bana" | Supabase project pause ho sakta hai — Supabase Dashboard → Restore project; Keepalive workflow chalayein |
| Logout karke dusra staff login kare to columns/filters kaise reset karein? | Columns/filters us browser me rehte hain (browser settings hain, account ke saath nahi). "Reset filters" aur Columns → "Reset to default" |
| URL/key badalna ho | Login screen → "Supabase connection setup" (ya `config.js` update karke push) |

---

## Developer notes
- Pure functions `core.js` me hain (Node me test ho sakti hain): `parseCsv`, `parseRegisterFile`, `mapHeaderColumns`, `buildPayload`.
- Koi build step / bundler nahi. CDN: `@supabase/supabase-js@2.49.4` (UMD) aur SheetJS `xlsx-0.20.3`.
- Verified against sample Nov 2026 RJT file: 649 RR rows, 726 non-zero charge items, 38 summary rows skipped, totals — Basic ₹1,70,26,89,080.35 · Other ₹6,63,16,460.13 · Rebate ₹1,20,93,571.32 · Total ₹1,75,69,37,815.00 · GST ₹7,23,21,358.00 · Final ₹1,82,92,59,173.00 · Weight 9,19,714.80 T.
- SQL files ko real Postgres (PGlite) par test kiya gaya hai: RLS/roles (anon/viewer/admin), atomic import, replace-on-reupload, rollback, naya charge code (bina DDL), delete cascade — 75 assertions pass. UI jsdom + real SheetJS par test ki gayi: 143 assertions pass (filters, sort, column picker, templates, CSV/Excel/PDF, upload, months, viewer restrictions).
