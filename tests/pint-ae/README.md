# PINT AE official validation rules

The two Schematron rule sets (compiled to XSLT) for UAE e-invoices, as published by the UAE Peppol Authority:
`resources.zip` from https://docs.peppol.eu/poac/ae/pint-ae/ (release notes: PINT AE Billing 1.0.4), downloaded Dec 2026.

- `trn-invoice/` — tax invoices (ubl:Invoice)
- `trn-creditnote/` — credit notes (cn:CreditNote)

`check.py` runs both on every sample file the app makes in `e2e/einvoice.test.js` (written to `$EINV_OUT`) and fails
on any failed rule. It needs Saxon-HE (XSLT 3.0): set `SAXON_CP` to its jar and lib (CI fetches it from Saxonica's
GitHub). Replace these files when a new PINT AE release is published.
