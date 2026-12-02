# Integració amb els sistemes del BST · HL7 FHIR R4

L'app i el backoffice exporten les dades en **HL7 FHIR R4 (4.0.1)**, l'estàndard d'interoperabilitat
sanitària que fan servir els sistemes del Departament de Salut i la majoria d'eines de banc de sang.
No cal cap conversió: el JSON es pot enviar directament a un servidor FHIR.

## Format

Cada exportació és un `Bundle` de tipus **`transaction`**:

```http
POST https://<servidor-fhir-del-bst>/fhir
Content-Type: application/fhir+json

{ "resourceType": "Bundle", "type": "transaction", "entry": [ … ] }
```

Cada entrada fa una **actualització condicional per identificador**
(`PUT Patient?identifier=https://bst.cat/fhir/sid/donor-id|BST-10001`). Per això es pot enviar el mateix
fitxer més d'una vegada sense duplicar donants, punts, cites ni donacions.

| Dada de l'app | Recurs FHIR | Identificador (`system`) |
|---|---|---|
| Donant | `Patient` | `https://bst.cat/fhir/sid/donor-id` → `BST-10001` |
| Grup sanguini declarat | `Observation` (LOINC **882-1**, estat `preliminary`) | — (POST amb `ifNoneExist`) |
| Punt de donació | `Location` (coordenades, adreça, horari) | `https://bst.cat/fhir/sid/donation-point` → `BST-HCB`, `BST-C13509-20261205` |
| Cita | `Appointment` | `https://bst.cat/fhir/sid/appointment-id` → `CITA-2026-123456` |
| Donació feta | `Encounter` (visita) + `Procedure` (extracció) | `https://bst.cat/fhir/sid/donation-id` → `DON-2026-1201001` |

## Terminologies

Tots els codis s'han verificat al servidor de terminologia d'HL7 (`tx.fhir.org`).

| Concepte | Sistema | Codi |
|---|---|---|
| Donació de sang total | SNOMED CT | `25179006` Whole blood unit collection |
| Donació de plasma | SNOMED CT | `20720000` Plasmapheresis |
| Donació de plaquetes | SNOMED CT | `72541002` Plateletpheresis |
| Teixits / medul·la | Codi propi `https://bst.cat/fhir/CodeSystem/donation-type` | `tissue_marrow` |
| Grup ABO i Rh | LOINC | `882-1` ABO and Rh group [Type] in Blood |
| O− … AB+ | SNOMED CT | `278148006` (O−), `278147001` (O+), `278152006` (A−), `278149003` (A+), `278153001` (B−), `278150003` (B+), `278154007` (AB−), `278151004` (AB+) |
| Hospital / unitat mòbil | HL7 v3 RoleCode | `HOSP` / `MOBL` |
| Edifici / vehicle | HL7 location-physical-type | `bu` / `ve` |
| Tipus de cita | HL7 v2-0276 | `ROUTINE` |
| Visita | HL7 v3 ActCode | `AMB` |
| Volum extret | UCUM | `mL` (extensió `https://bst.cat/fhir/StructureDefinition/collected-volume`) |

Tots els tipus de donació porten també el codi propi del BST (`whole_blood`, `plasma`, `platelets`,
`tissue_marrow`), perquè els sistemes que no fan servir SNOMED CT els puguin mapejar.

Estats de la cita: `scheduled` → `booked`, `checked_in` → `arrived`, `completed` → `fulfilled`,
`cancelled` → `cancelled`, `no_show` → `noshow`.

## On es genera

- **App del donant**: registre de la cita (pantalla de confirmació) i historial de donacions (perfil).
- **Backoffice**: exportació de les cites filtrades, d'una sola cita i de totes les donacions.
- **Base de dades**: cada cita guarda el seu Bundle a `appointments.record` (la funció `book_appointment`
  hi posa l'identificador definitiu). Els sistemes del BST el poden llegir per l'API REST de Supabase.

Codi: [`src/lib/fhir.js`](../src/lib/fhir.js). Proves: cada Bundle es valida contra l'esquema JSON oficial
de FHIR R4 i es comprova que totes les referències internes es resolen
([`tests/unit.test.mjs`](../tests/unit.test.mjs)).

## Pendent d'acordar amb el BST

- Els `system` dels identificadors (`https://bst.cat/fhir/...`) són una proposta: cal fer-los coincidir amb
  els OID o URI que ja fa servir el BST.
- L'identificador **ISBT 128** de cada unitat (DIN) l'assigna el BST en l'extracció; es pot afegir com a
  `Procedure.identifier` quan els sistemes del BST el retornin.
- El grup sanguini és el que declara el donant (`preliminary`) fins que el laboratori el confirma.
