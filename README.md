# BST App · Prototip

Prototip navegable en React de l'app del **Banc de Sang i Teixits de Catalunya**,
fet a partir del disseny de Figma d'**Adrian Ursu, Álvaro García i Sergi Romero**.

![Pantalles 1](docs/pantalles-1.png)
![Pantalles 2](docs/pantalles-2.png)

## Pantalles

| Pantalla | Què s'hi pot fer |
|---|---|
| **Inici de sessió** | Supabase Auth (o mode demo); la sessió es manté en recarregar |
| **Registre** | Alta de donant amb validació (edat 18–65, telèfon, codi postal) i consentiment RGPD |
| **Recuperar accés** | Enllaç per correu per crear una contrasenya nova |
| **Inici** | Grup sanguini, nivell, període de descans, **QR real** amb JSON i propera cita |
| **Donar** | Cerca per text o **geolocalització**, distàncies reals, horari obert/tancat i tipus de donació |
| **Reserva d'hora** | 5 dies, franges amb **places reals** (2 per franja), respecta el període de descans |
| **Confirmació** | Resum, QR de la cita, **registre JSON** i cancel·lació |
| **Comunitat** | Fòrum amb **valoracions d'1 a 5 estrelles**, filtres per zona i per data |
| **Impacte** | Mil·lilitres, punts i nivell calculats amb les donacions reals |
| **Perfil** | Carnet digital, **edició de dades**, renovar el QR, exportació i tancar sessió |
| **Historial** | Donacions completades i **exportació JSON** (total o per donació) |

## Registre de donacions en JSON

Perquè la informació de l'app es pugui importar als sistemes actuals del BST sense
feina manual, l'app genera dos tipus de registre:

- **`appointment`**: es crea en confirmar una reserva d'hora.
- **`donation_history`**: historial de donacions completades, sencer o d'una sola donació.

Es poden **descarregar** com a fitxer `.json` o **copiar** al porta-retalls.

Característiques del format:

- Claus en `snake_case` i valors codificats (`whole_blood`, `plasma`, `platelets`, `tissue_marrow`).
- Dates en ISO 8601, telèfons en E.164 i grup sanguini separat en ABO i Rh.
- Versió explícita (`schema_version`) per poder evolucionar-lo sense trencar integracions.
- Camp `isbt128_donation_id` reservat per a l'identificador ISBT 128 que assigna el BST.

L'esquema complet (JSON Schema 2020-12) és a
[`docs/bst-donation-record.schema.json`](docs/bst-donation-record.schema.json),
i la generació a [`src/lib/bstRecord.js`](src/lib/bstRecord.js).

> El format és una proposta: caldria validar els noms de camps i codis de centre
> amb l'equip tècnic del BST abans d'una integració real.

## Valoracions al fòrum

En publicar un missatge, el donant pot valorar la seva donació en tres aspectes,
d'1 a 5 estrelles:

- **Temps**: espera i durada.
- **Satisfacció**: tracte i experiència.
- **Tornaria a donar**: probabilitat de repetir.

Si el missatge és una pregunta, es pot desactivar la valoració. El fòrum mostra la
**mitjana** de les valoracions de la zona filtrada, una dada útil per al BST per
detectar punts amb massa espera o experiències millorables.

## Mode demo i mode real (automàtic)

En arrencar, l'app mira la base de dades i tria el mode sola:

- **Mode demo** (mentre no s'ha aplicat la migració): l'app i el backoffice accepten **qualsevol correu
  i contrasenya**, el backoffice (`#/backoffice`) s'obre sense login i tothom entra com el donant
  de demo **Marc Vila (BST-84920)**. Els canvis del perfil es guarden al navegador.
- **Mode real** (després d'aplicar [`TOT_EN_UN.sql`](supabase/migrations/TOT_EN_UN.sql)): Supabase Auth,
  cada donant veu només les seves dades i el backoffice només és per al personal.

En tots dos modes, reserves, QR, escàner, arribada, donació i fòrum es desen a Supabase i es veuen en
temps real, i una cita només es pot marcar com a feta el dia que toca (o després).
Es pot forçar un mode amb `VITE_REAL_AUTH=true` o `false` al `.env`.

## QR del donant

El QR de la pantalla d'Inici és un codi real (llegible per qualsevol escàner) que conté un JSON:

```json
{
  "type": "bst.checkin",
  "v": 1,
  "donor_id": "BST-10001",
  "token": "uuid secret del donant",
  "appointment_id": "CITA-2026-123456",
  "appointment_token": "uuid secret de la cita"
}
```

- Els **tokens** són aleatoris i es guarden a la base de dades: un QR inventat o copiat d'un altre
  donant no es pot validar. El donant pot **renovar el QR** des del perfil (invalida l'anterior).
- Si el donant té una cita, el QR la porta; si no, només identifica el donant.
- El personal el llegeix al backoffice (**Escàner QR**) amb la càmera, pujant una foto o enganxant el JSON.
  La funció `verify_qr` comprova els tokens i mostra el donant i la cita; des d'allà es registra
  l'**arribada** i la **donació feta** (que apareix a l'historial del donant en temps real).

## Backoffice del BST i base de dades

L'app i el backoffice comparteixen una base de dades **Supabase** (PostgreSQL gestionat), **en temps real**.

```
App del donant ──reserva / QR──▶ Supabase ◀──escàner / gestió── Backoffice del BST ──JSON──▶ Sistemes del BST
```

El backoffice s'obre afegint **`#/backoffice`** a la URL de l'app i **només hi pot entrar el personal**
(taula `staff`). Té:

- **Resum**: cites programades, donacions del mes, satisfacció mitjana i % que tornaria a donar.
- **Escàner QR**: valida el QR del donant i registra arribada, donació feta o no presentat.
- **Cites**: les reserves que arriben de l'app i el seu estat.
- **Donacions**: totes les donacions i l'**exportació JSON** per als sistemes del BST.
- **Valoracions**: mitjana de temps, satisfacció i «tornaria a donar» per punt de donació.

L'app i el backoffice tenen **sessions separades**: es poden tenir oberts alhora al mateix navegador.

### Seguretat

- **Supabase Auth** per a donants i personal.
- **RLS**: cada donant només veu les seves cites i donacions; el personal ho veu tot.
- Les cites i donacions només es creen amb funcions de la base de dades (`book_appointment`,
  `complete_appointment`…), que validen places, període de descans i permisos.
- L'autor dels missatges del fòrum el posa la base de dades a partir de la sessió.

### Posada en marxa del login real (una sola vegada, 2 minuts)

1. Supabase → **SQL Editor**: enganxa i executa [`supabase/migrations/TOT_EN_UN.sql`](supabase/migrations/TOT_EN_UN.sql)
   (si la base de dades és nova, primer [`supabase/schema.sql`](supabase/schema.sql)). Es pot tornar a executar sense problemes.
   - Els comptes que ja existeixen passen a ser **personal del BST** i també donants.
   - Els comptes nous que es registren a l'app són **donants**, amb el correu confirmat automàticament.
2. Supabase → **Authentication → URL Configuration**: posa l'adreça de GitHub Pages com a *Site URL*
   i afegeix-la (i `http://localhost:5173`) a *Redirect URLs*, perquè funcioni «Has oblidat la clau?».
3. Recarrega l'app: passa sola al mode real.

Per donar d'alta més personal:

```sql
insert into staff (user_id, full_name) select id, 'Nom Cognom' from auth.users where email = 'persona@bst.cat';
```

Connexió: fitxer `.env` amb `VITE_SUPABASE_URL` i `VITE_SUPABASE_ANON_KEY` (la clau publicable);
a GitHub, com a *secrets* del repositori amb el mateix nom.

## App instal·lable (PWA)

Des del mòbil, **Afegeix a la pantalla d'inici**: s'obre a pantalla completa amb la icona del BST.
El *service worker* demana sempre la versió nova a la xarxa i només fa servir la còpia desada si no
hi ha connexió; les dades de Supabase no es desen mai al dispositiu.

## Proves

```bash
npm test           # unitàries + base de dades (s'executen també a cada publicació)
npm run test:e2e   # flux complet amb Chrome contra http://localhost:4173 (npm run build && npx vite preview)
```

- **Unitàries** ([`tests/unit.test.mjs`](tests/unit.test.mjs)): punts i nivells, període de descans, validacions,
  horaris, distàncies, QR (es genera i es torna a llegir amb el logo al mig) i registres JSON contra l'esquema.
- **Base de dades** ([`tests/db.test.mjs`](tests/db.test.mjs)): executa el SQL en un PostgreSQL en memòria i comprova
  la seguretat (RLS), places per franja, període de descans, QR falsos i tancament de cites.
- **E2E** ([`tests/e2e.mjs`](tests/e2e.mjs)): login, reserva, QR, escàner del backoffice, cancel·lació, fòrum i perfil.

## Executar en local

Cal Node.js 18 o superior.

```bash
npm install
npm run dev
```

## Publicar a GitHub Pages

El repositori inclou un flux de GitHub Actions que publica el prototip a cada push
a `main`. Per activar-lo: **Settings → Pages → Source: GitHub Actions**.

> Totes les dades són d'exemple. Prototip acadèmic.
