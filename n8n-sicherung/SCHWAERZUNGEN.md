# Geschwärzte Stellen

Erzeugt von `team/server/n8n-sichern.mjs`. Ersetzt durch `«GESCHWÄRZT»`; die Werte stehen nur in n8n und in der vollständigen Sicherung außerhalb des Repos. Vor dem Commit durchsehen, ob etwas fehlt.

| Workflow | Knoten | Stelle | Regel |
|---|---|---|---|
| ⚠️ Überwacher – Fehler-Benachrichtigung | E-Mail an Timo | `parameters.toEmail` | E-Mail-Adresse |
| ChatGPT Ads – Automatischer Stopp bei 100 € ohne Lead (seit Neustart 19.11.) | Meldung an Timo | `parameters.fromEmail` | E-Mail-Adresse |
| ChatGPT Ads – Automatischer Stopp bei 100 € ohne Lead (seit Neustart 19.11.) | Meldung an Timo | `parameters.toEmail` | E-Mail-Adresse |
| ChatGPT Ads – Automatischer Stopp bei 100 € ohne Lead (seit Neustart 19.11.) | Meldung an Timo | `credentials.smtp.name` | E-Mail-Adresse |
| ChatGPT Ads – Tagesbericht Momentum | Bericht an Timo | `parameters.fromEmail` | E-Mail-Adresse |
| ChatGPT Ads – Tagesbericht Momentum | Bericht an Timo | `parameters.toEmail` | E-Mail-Adresse |
| ChatGPT Ads – Tagesbericht Momentum | Bericht an Timo | `credentials.smtp.name` | E-Mail-Adresse |
| Klassenbuch – Themen & Zusammenfassung | Konfiguration | `parameters.assignments.assignments[1].value` | E-Mail-Adresse |
| Klassenbuch – Wochenlauf (Produktiv, PostgreSQL) | Konfiguration | `parameters.assignments.assignments[1].value` | E-Mail-Adresse |
| Klassenbuch – Wochenlauf (Produktiv, PostgreSQL) | Auswertung | `parameters.jsCode` | E-Mail-Adresse |
| Klassenbuch – Wochenlauf (Produktiv) | Konfiguration | `parameters.assignments.assignments[1].value` | E-Mail-Adresse |
| Klassenbuch – Wochenlauf (Produktiv) | Auswertung | `parameters.jsCode` | E-Mail-Adresse |
| Klassenbuch Teams – Wochenlauf (Kurs Dez 2026) | Info an Timo bauen | `parameters.jsCode` | langer Hex-Wert |
| KOM TEST: Supabase-Funktionen prüfen (manuell) | Signatur falsch | `parameters.jsonBody` | langer Hex-Wert |
| LEADMAGNET: Unternehmer (Förder-Check, Lernstand) | Ergebnis per Mail | `credentials.smtp.name` | E-Mail-Adresse |
| PORTAL: Datenbank-Wahl setzen | Anfrage prüfen | `parameters.jsCode` | bekannter Wert |
| PORTAL: Fehlermeldung (PostgreSQL-Entwicklung) | E-Mail | `parameters.toEmail` | E-Mail-Adresse |
| SOCIAL: Kommentar-Stichwort → DM (Instagram, Momentum) | Verify-Token prüfen | `parameters.jsCode` | geheime Konstante im Code |
| SOCIAL: Kommentar-Stichwort → DM (Instagram, Momentum) | Signatur prüfen & Kommentare lesen | `parameters.jsCode` | geheime Konstante im Code |
| SOCIAL: Momentum Kommentar-Keyword → DM | Meta-Verifizierung korrekt? | `parameters.conditions.conditions[1].rightValue` | langer Hex-Wert |
| TEAM: Einmal-Import Projekte und Links aus Notion | Import vorbereiten | `parameters.jsCode` | langer Hex-Wert |
| TEST: Klassenbuch – Wochenlauf (Produktiv, PostgreSQL) | Konfiguration | `parameters.assignments.assignments[1].value` | E-Mail-Adresse |
| TEST: Klassenbuch – Wochenlauf (Produktiv, PostgreSQL) | Auswertung | `parameters.jsCode` | E-Mail-Adresse |
| VERTRIEB: Reaktivierung Antwort → Portal-Aufgabe | Eingang prüfen | `parameters.jsCode` | bekannter Wert |
| VERTRIEB: Reaktivierung Antwort → Portal-Aufgabe (PostgreSQL) | Eingang prüfen | `parameters.jsCode` | bekannter Wert |
