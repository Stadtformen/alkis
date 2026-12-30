# Stadtform ALKIS

[**Karte öffnen**](https://stadtformen.github.io/alkis/) · [Düsseldorf 2020](https://stadtformen.github.io/alkis/#kataster2020) · [Schutzbunker im Kataster 2020](https://stadtformen.github.io/alkis/#bunker2020) · [U-Bahn an der Heinrich-Heine-Allee](https://stadtformen.github.io/alkis/#kreuzung) · [Augsburg](https://stadtformen.github.io/alkis/#augsburg)

Die Karte zeigt Gebäude, Verkehrsbauwerke und Luftbilder in Nordrhein-Westfalen und Bayern. In NRW kommen Katasterdaten aus dem aktuellen ALKIS-Dienst des Landes hinzu. In Bayern zeigt die Karte vereinfachte Gebäudeumrisse aus der Webkarte Vektor. Je nach Region stehen unterschiedliche Ebenen und Suchfunktionen zur Verfügung.

## Große Kartenausschnitte

Die Karte lädt Gebäude, Stützmauern und Fahrbahnränder in NRW bei großen Ausschnitten in Teilflächen. Sie beginnt in der Mitte und zeigt beim Laden der Gebäude den Fortschritt an. Ein Stern an einer Ebenenzahl bedeutet, dass die Daten unvollständig sind. Bei einem Ausfall kannst du mit **Daten neu laden** den Abruf wiederholen. Der Export kennzeichnet eine noch laufende oder unvollständige Abfrage mit `truncated: true`.

## Düsseldorf damals und heute

Zoome in ein Viertel und schalte unter **Düsseldorf · 2020** die Gebäude, die Flurstücke oder beides ein. Mit **Gebäude · heute** kannst du die heutigen Umrisse darüberlegen. Die historischen Umrisse erscheinen dann orange gestrichelt. Die Luftbilder stammen unabhängig davon aus dem aktuellen Bilddienst.

**Schutzbunker · 2020** zeigt acht damalige Einträge an vier Standorten. Klicke einen Ortsnamen an, um die einzelnen Grundrisse zu sehen. Die historische Einstufung gibt keine Auskunft über heute nutzbare Schutzräume. Über **Zurücksetzen** kannst du wieder alle Gebäudefunktionen sehen. Die vollständigen Archivdaten erscheinen bei einem Kartenausschnitt von höchstens 1,6 km je Seite.

Du kannst Objekte auswählen, Strecken messen und die sichtbaren Geometrien als JSON in ETRS89 / UTM 32N (EPSG:25832) exportieren. Die Karte dient der Orientierung. Ein Grundriss gibt weder die Tiefe noch die genaue räumliche Verbindung unterirdischer Bauwerke an.

## Daten und Lizenzen

- **Nordrhein-Westfalen** · [ALKIS](https://www.wfs.nrw.de/geobasis/wfs_nw_alkis_aaa-modell-basiert?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetCapabilities), ATKIS Basis-DLM, Gebäudereferenzen, Orthofotos und [vereinfachte Grundrissdaten 2020](https://www.opengeodata.nrw.de/produkte/geobasis/lk/hist/hist_gru_vereinfacht_gpkg/2020/) von Geobasis NRW, [dl-de/zero-2-0](https://www.govdata.de/dl-de/zero-2-0). Die Übersicht fasst Nutzungsflächen zusammen. Die Ortsnamen der vier Standorte folgen den [Düsseldorfer Wohnquartiergrenzen](https://opendata.duesseldorf.de/dataset/wohnquartiergrenzen-d%C3%BCsseldorf).
- **Bayern** · Geobasisdaten der [Bayerischen Vermessungsverwaltung](https://www.geodaten.bayern.de) (Daten verändert), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Weitere Quellen der [Webkarte Vektor](https://geodaten.bayern.de/odd/m/3/pdf/webvektor_nutzungshinweise.pdf) sind © GeoBasis-DE / BKG 2022 (Daten verändert), [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0), das Bayerische Landesamt für Statistik und das Zentrale Haltestellenverzeichnis (zHV) des DELFI e.V.
- **Orte und Grenzen** · © [BKG](https://www.bkg.bund.de) (2026), [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0). [GN250](https://sgx.geodatenzentrum.de/web_public/gdz/datenquellen/datenquellen_gn250.pdf) und [VG250](https://sgx.geodatenzentrum.de/web_public/gdz/datenquellen/datenquellen_vg_nuts.pdf) für NRW und Bayern ausgewählt, gerundet und vereinfacht.

## Datenschutz

[GitHub Pages](https://docs.github.com/de/pages/getting-started-with-github-pages/what-is-github-pages#data-collection) liefert die Anwendung und die Archivkacheln aus und protokolliert IP-Adressen zu Sicherheitszwecken. Weitere Informationen enthält die [Datenschutzerklärung von GitHub](https://docs.github.com/de/site-policy/privacy-policies/github-general-privacy-statement).

Der Browser fragt bei den jeweiligen Landesdiensten direkt Kartenobjekte und Luftbilder ab. Dabei erhalten die Dienste die IP-Adresse sowie je nach Ansicht den Kartenausschnitt, Ebenen, Filter oder Kachelnummern. Das kann schon beim Öffnen der Karte geschehen. Die Ortsnamensuche läuft im Browser. Für die NRW-Adresssuche übermittelt die Karte die angefragte Adresse an Geobasis NRW.

Importierte XML-Dateien werden im Browser verarbeitet. Wenn das Orthofoto eingeschaltet ist, fragt der Browser den Bildausschnitt auch für importierte Objekte beim Landesdienst an. Schalte bei sensiblen Standorten vor dem Import das Orthofoto aus. Geteilte Kartenlinks können Koordinaten, Filter und Objektkennungen enthalten.

## Quellcode und Veröffentlichung

Der [Quellcode der Webanwendung](web/) steht unter der [GNU GPL Version 3](LICENSE) (GPL-3.0-only). Für die Geodaten gelten die oben aufgeführten Lizenzen.

Der [Pages-Workflow](https://github.com/Stadtformen/alkis/actions/workflows/pages.yml) wird von Hand auf dem Hauptzweig gestartet. Er prüft die Dateiliste und die SHA-256-Prüfsummen und veröffentlicht nur den Inhalt von `web/`. Ein Push allein ändert die öffentliche Karte nicht.
