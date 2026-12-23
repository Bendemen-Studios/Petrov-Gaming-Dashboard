# Petrov Gaming Dashboard — VPS Edition v1.4.0 — Intelligent Gaming Assistant

Een zelfstandige Nederlandse, privé-webapp met dezelfde dashboardindeling als het bestaande ChatGPT-dashboard. De server gebruikt Node.js 22.13+ (22.24 aanbevolen), SQLite en een eventueel bestaande lokale Ollama-server. Geen OpenAI-API-key, npm-package-download of cloudhosting nodig voor de kernapp. De optionele claimer vereist Playwright en Chromium. Internet is wel vereist voor live winkel- en nieuwsgegevens. De bestaande ChatGPT-site en vier berichten blijven onveranderd; deze VPS draait onafhankelijk.

## Inhoud
- Steam-wishlist via de publieke Steam catalogus in EUR (NL) en UAH (UA), met dagelijkse metingen en 7/30/90-daagse historie; geen regioverandering.
- Twee hardwarelijsten, exacte MPN-vergelijking via de gespecificeerde webshops, lokaal instelbare namen en echte winkelprijzen. Prijzen worden alleen geregistreerd als de pagina één overeenkomstig gestructureerd product met EUR-prijs teruggeeft. Geen onbekende verzendkosten als nul. Een niet bereikbare bron laat de vorige meting intact.
- Actieve Epic giveaway via publieke promotiefeed. Steam/GOG-winkelcontrole is voorlopig indicatief: geen volledige tijdelijke gratis games automatisch afleiden uit algemene winkelpagina's. Handmatige geverifieerde bron en deal kunnen via Bronnen & status worden toegevoegd.
- Optionele privébestanden met eerder opgeslagen prijsmetingen, Steam-snapshots en briefings worden bij een nieuwe database eenmalig ingevoerd. De openbare repository bevat geen persoonlijke snapshots. Een bestaande database wordt nooit opnieuw geseed.
- Ollama chat en korte samenvattingen, met de opgeslagen brondata als context, los van prijs- en deadlinegegevens. Een taalmodel kan zich vergissen, dus originele links blijven zichtbaar; AI heeft geen toegang tot winkelaccounts, shell of aankopen. Als AI offline is, verschijnen de verzamelde feiten nog steeds.
- Elke dag 10:00, 12:00, 20:00 en 22:00 Europe/Amsterdam. Bij een herstart wordt alleen het meest recente gemiste tijdvak ingehaald; eerder opgeslagen tijdvakken worden niet gedupliceerd. Dagelijkse prijsmeting gebeurt vanaf het eerste tijdvak. Handmatige verversing mogelijk.
- Gamescom: de officiële voucherpagina wordt gecontroleerd. De beschikbaarheid per ticketoptie, losse tickets en live datum-specifieke hotelprijzen zijn niet betrouwbaar via een eenvoudige websiteparser; voeg die handmatig toe met datum, prijs, voorwaarden en bron. Geen verzonnen voorraad.
- Ramageddon: prijsmetingen voor het RAM-onderdeel uit de catalogus plus nieuwsfeeds; aanvullende consumer-DDR5 benchmarks kunnen via catalog.json worden toegevoegd.
- Claim CSV van Free Game Claimer wordt op de privé-VPS opgeslagen en tussen apparaten gedeeld. Bestaande browserclaims uit v1.0.0 worden bij openen van dezelfde origin samengevoegd zonder de originele lokale kopie te verwijderen. Automatische claims via de optionele VPS-worker staan standaard uit.

## Nieuw in v1.4.0 — Intelligent Gaming Assistant

- **Prijsanalyse:** de assistent analyseert de volledige opgeslagen Steam-wensenlijst per gekozen valuta (EUR of UAH, niet omgerekend) en de geverifieerde hardwaremetingen. De prijsverandering en laagste prijs zijn uitsluitend berekend uit maximaal 90 meetdagen vóór/tot de laatste meting. Bij onvoldoende geschiedenis of een oude meting geeft de app geen stellig aankoopadvies. Hardwareprijzen zijn productprijzen vóór verzending; alleen bestelbare of beschikbare waarnemingen tellen mee.
- **Persoonlijke aanbevelingen:** stel een gamebudget per gekozen valuta, minimale korting, genres/interesses en dagelijkse briefing in. Budget/korting en wishlistvolgorde zijn deterministische filters; genres en interesses dienen als context voor Ollama, niet als geverifieerde metadata. De analyse toont ook opgeslagen releasedatums, hardware-upgradebudget en Gamescom-budget.
- **Vraag Ollama:** zoekt over de volledige opgeslagen wishlist en selecteert relevante matches, plus een begrensde context van recente briefings en analyses. De lokale AI heeft geen toegang tot winkelaccounts, tools, shell, aankopen, claims of webbrowser. Een wachtrij beperkt gelijktijdige Ollama-verzoeken; bij drukte of storing blijven de feitelijke analyses beschikbaar. AI-advies is geen prijsvoorspelling.
- **Dagelijkse AI-briefing:** na de eerste afgeronde dagelijkse briefing wordt één extra persoonlijke samenvatting opgeslagen. De bestaande vier dagelijkse updates veranderen niet. Je kunt deze functie uitschakelen of handmatig opnieuw genereren. Een mislukte hergeneratie overschrijft geen bestaande succesvolle briefing. Nieuwe gegevens staan onder `assistant/*` in dezelfde SQLite-database.

### Beveiligde ChatGPT-koppeling (optioneel, read-only)

Een aparte MCP stdio-server leest alleen de opgeslagen analyses, hardwareprijzen, Steam-wishlistzoekresultaten en recente AI-briefings. Ook budgetsamenvattingen en claimtotaal kunnen in de overzichtstool zichtbaar zijn. Deze gegevens zijn privé; maak de plugin alleen beschikbaar voor de bedoelde persoon/workspace. De nieuwe server draait uitsluitend als lokaal stdio-proces en opent geen poort. De bestaande dashboard-MCP route is onafhankelijk en bevat schrijfacties; gebruik die **niet** voor de nieuwe ChatGPT-koppeling.

De verbinding is voorbereid maar nog niet met jouw ChatGPT-account geactiveerd. OpenAI Secure MCP Tunnel vereist een passende workspace/Platform-configuratie en autorisatie. Volg de officiële [Secure MCP Tunnel-documentatie](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels). Geen tokens naar GitHub of chat kopiëren.

1. Zet op de VPS in je bestaande `.env` de opt-in `ASSISTANT_MCP_ENABLED=1`. Houd de bestanden en database onder dezelfde beschermde servicegebruiker.
2. Installeer de officiële `tunnel-client` volgens de Platform-tunnelinstellingen. Maak een private tunnel met de benodigde workspace- en runtime-rechten. Gebruik de lokaal beveiligde runtime-key zoals beschreven in de officiële handleiding; deze app vraagt niet om een OpenAI-sleutel.
3. Configureer de tunnel voor **stdio**, met als MCP-opdracht (pas installatiepad aan):

   ```bash
   node --env-file-if-exists=/opt/petrov-gaming/.env /opt/petrov-gaming/assistant-mcp.mjs
   ```

   Gebruik rechtstreeks Node (geen npm-uitvoer op stdout). Controleer de tunnel via `tunnel-client doctor` en start hem volgens de officiële handleiding. De database wordt geopend in read-only modus; de MCP-server kan geen data aanpassen.
4. In ChatGPT Plugins: voeg een private custom MCP-server toe, kies **Tunnel**, selecteer de ingestelde tunnel en controleer de toolmetadata. Deel hem niet publiek. Test `gaming_summary` en `find_game`. Pas na een geslaagde toolcall is de daadwerkelijke koppeling klaar.
5. Als de verbinding niet meer nodig is, stop de tunnel-client en zet `ASSISTANT_MCP_ENABLED=0`. De VPS-dashboardfuncties blijven onafhankelijk.

De app gebruikt geen OpenAI-API voor lokale AI. Bij een externe ChatGPT-toolcall worden de geselecteerde resultaten via de tunnel naar ChatGPT doorgegeven; dat is geen uitsluitend lokale verwerking. Gebruik de nieuwe read-only ingang, niet de historische schrijf-API.

## Nieuw in v1.3.0 — Gamescom Center

De Gamescom-pagina is uitgebreid met vijf onderdelen: Overzicht, Tickets, Hotels, Reisplanning en Budget. De bestaande briefings blijven beschikbaar.

- **Gamescom 2027:** 23–29 augustus 2027, publiek 26–29 augustus; Opening Night Live op 24 augustus in de LANXESS arena. Bron: [officiële Gamescom-site](https://www.gamescom.global/en), gecontroleerd 23 december 2026. De standaard reisdata 25–29 augustus dienen alleen als bewerkbaar voorbeeld, niet als reservering.
- **Automatische bronmonitor** op de bestaande vier dagelijkse tijdstippen (10:00, 12:00, 20:00, 22:00 Nederlandse tijd). De officiële ticket-, voucher-, evenement- en hotelpagina worden onafhankelijk van de prijsbriefing gecontroleerd. De eerste succesvolle controle is de nulmeting. Nieuwe of verdwenen relevante tekstsignalen geven één melding in het bestaande meldingencentrum; bij een niet-leesbare bron blijft de laatste geldige waarneming bewaard. Handmatig controleren kan maximaal eenmaal per vijf minuten. Tekstsignalen zijn geen bewijs dat een bepaald ticket of hotel nog te boeken is.
- **Ticketmonitor:** bewaar een gedateerde meting van losse tickets, dagtickets en bundels met aanbieder, prijs per persoon, status, voorwaarden en exacte bron. Een nieuwe handmatige beschikbaarheidsmelding geeft een notificatie. Prijzen/voorraad van niet-openbare ticketshops worden niet verzonnen of automatisch geboekt.
- **Hotelvergelijking:** voeg een gecontroleerde totale hotelprijs toe voor de specifieke periode, gasten en kamers, inclusief belasting- en toeslagstatus, annuleringsvoorwaarden, aanbieder en bron. Historie per vergelijkbare offerte blijft bewaard. Alleen dezelfde reisdata en bezetting worden vergeleken; bekende all-in prijzen en beschikbare opties krijgen voorrang. Een nieuwe passende beschikbare all-in meting op of onder de ingestelde hoteldoelprijs triggert een melding. Onbekende kosten worden niet als nul behandeld. Een bronmonitor vervangt geen datum-specifieke hotelprijs-API; live hotelprijzen moeten voorlopig handmatig worden ingevoerd of door een afzonderlijke geautoriseerde bron naar de API worden geïmporteerd.
- **Reisplanning:** vertrekplaats, reisdata, vervoer, gasten, kamers, dagplanning met lokale tijden en links naar officiële treinplanners en routezoekopdracht. Geen live route-ETA, reserveringen of automatische aankopen.
- **Budget:** groepstotalen voor tickets, hotel, vervoer, eten/drinken en overig. Koppel een specifieke prijsmeting of voer een handmatige kostenschatting in. Ticketprijs per persoon wordt met het aantal gasten vermenigvuldigd; gebruik handmatige totale ticketkosten wanneer verschillende tickets nodig zijn. Een hotelmeting voor afwijkende reisdata of bezetting telt niet mee. Onvolledige en verouderde metingen worden expliciet gemarkeerd.
- Alle gegevens zijn in nieuwe `gamescom/*` SQLite-sleutels opgeslagen; oudere Gamescom-briefings, wensenlijsten, claims, pc-configuratie, prijsalarmen en andere gegevens blijven intact.

## Nieuw in v1.2.1 — VPS Free Game Claimer (beta)

Een originele, afgescheiden worker geïnspireerd op de functies van de browserextensie Free Game Claimer. De dashboardserver zelf heeft geen winkelwachtwoorden nodig. De worker voert openbare controles uit en kan via de normale winkelinterface proberen een geverifieerde gratis basisgame aan je bibliotheek toe te voegen.

**Accountrisico en beperkingen:** Steam verbiedt geautomatiseerde interactie in de [Steam Subscriber Agreement, sectie 4.C](https://store.steampowered.com/subscriber_agreement/). Ook Epic heeft [gebruiksvoorwaarden](https://legal.epicgames.com/epicgames/tos) en kan automatisering blokkeren. Gebruik de lijstmodus als je dit risico niet wilt lopen. Automatisch claimen is standaard UIT (per winkel afzonderlijk inschakelen na expliciete waarschuwing). De actuele winkelinterfaces en echte claims zijn niet live getest; behandel dit als beta. Winkelwijzigingen kunnen ertoe leiden dat een claim handmatige controle vereist. Geen omzeiling van CAPTCHA, leeftijdscontrole, 2FA of andere blokkades; geen wachtwoordinvoer door de app of betaalde bestellingen. Geen garantie dat alle gratis games worden ontdekt.

### VPS-installatie

Na de normale dashboardupgrade, werk als dezelfde **niet-root** servicegebruiker die schrijfrechten op de dashboarddatabase heeft. Voer dit eenmaal uit:

```bash
cd /opt/petrov-gaming
npm --prefix claimer install
cd claimer
npx playwright install --with-deps chromium
cd ..
```

Playwright vereist internet voor installatie en actuele Chromium-binaries. De dependency wordt alleen voor de claimer geïnstalleerd; de rest van het dashboard blijft zonder extra npm-packages werken. Laat de Chromium-sandbox ingeschakeld. Als je VPS sandboxing niet ondersteunt, gebruik de lijstmodus in plaats van de sandbox uit te zetten.

### Eenmalig inloggen op de VPS

De worker maakt een afgescheiden persistent Chromium-profiel in `data/claimer-profile/` met rechten 0700 (optioneel `CLAIMER_PROFILE` in .env). Deze map bevat gevoelige browsersessiegegevens: deel of publiceer deze nooit, ook niet via publieke back-ups. De worker slaat zelf geen winkelwachtwoorden of tokens op; Chromium bewaart je normale sessie. Gebruik een beveiligde grafische sessie op je VPS (bijv. VNC via een SSH-tunnel; bind VNC uitsluitend aan localhost) of bestaande SSH X11-forwarding. Open geen publieke VNC- of remote-debuggingpoort.

```bash
# Stop eerst de worker indien hij al draait:
pm2 stop petrov-claimer
# Voer vanuit de beveiligde grafische sessie, als dezelfde gebruiker, uit:
cd /opt/petrov-gaming
npm run claimer:login
```

Log handmatig in op de geopende Epic- en Steam-pagina's. Rond 2FA en eventuele CAPTCHA zelf af. Sla geen wachtwoorden op in Chromium. Sluit daarna het browservenster volledig. Start de achtergrondworker (zonder grafische sessie, headless):

```bash
cd /opt/petrov-gaming
pm2 start deploy/claimer.ecosystem.cjs
pm2 save
pm2 logs petrov-claimer --lines 50
```

Voer de worker niet dubbel uit, en start geen loginbrowser terwijl de worker gebruikt maakt van het profiel. Als je geen PM2 gebruikt, kun je dezelfde opdracht `npm run claimer` onder een eigen serviceproces als dezelfde niet-root gebruiker laten draaien. De database dient dezelfde DATABASE_PATH te hebben als de dashboardserver. Het browserprofiel hoort niet in Git; standaard valt het onder data/ en .gitignore. Voeg bij een afwijkend pad zelf de noodzakelijke beveiliging en uitsluiting toe.

### In het dashboard

Open **Auto Claimer**. Kies Epic/Steam, een interval (1/6/12/24 uur) en zet de periodieke controle aan. Test eerst met automatisch claimen uit. De knop Controleer nu plant een controle in (maximaal één per vijf minuten). Activeer desgewenst automatische claims per winkel na het bevestigen van het accountrisico. De worker loopt ook als je eigen pc uitstaat; de VPS moet aanstaan en de sessie moet geldig blijven.

- Epic controleert de officiële aanbodfeed op een actief, eerder betaald basisspel met prijs nul. Steam verifieert de 100%-korting nogmaals via de openbare productdetailbron. Free-to-play, DLC, free weekends en onzekere prijzen worden niet automatisch geclaimd.
- De normale browserinterface moet direct bij de claimknop een gratis prijs tonen. Epic-checkout wordt alleen bevestigd bij een exact nul-totaal en exact product. Bij onzekerheid, blokkade of ontbrekende bevestiging stopt de worker voor die winkel. Geen private checkout-API's.
- Een bevestigde claim verschijnt in de bestaande claimhistorie en het meldingencentrum. Een klik alleen telt niet als succesvolle claim. Al bezeten games worden apart gelabeld. Een onderbroken of onzekere claim wordt niet automatisch herhaald: controleer de bibliotheek en plan hem desgewenst opnieuw in.
- De status, planning en aanbiedingen staan in nieuwe `claimer/*` SQLite-sleutels. De eerder opgeslagen data blijven intact. Maximaal tien claimpogingen per ronde, pauze tussen pogingen, geen CAPTCHA-omzeiling.

## Nieuw in v1.2.0 — PC Upgrade Center

- Registreer je huidige pc en je geplande onderdelen per categorie (CPU, moederbord, RAM, GPU, voeding, behuizing, koeling, opslag, ventilatoren). Koppel een onderdeel aan een winkels-SKU uit je bestaande wensenlijst of voeg het handmatig toe. Een gepland onderdeel vervangt dezelfde categorie van de huidige pc in de compatibiliteitsanalyse. Er is één configuratieregel per categorie; meerdere identieke exemplaren kunnen als aantal worden opgenomen.
- Compatibility checks: CPU-socket, RAM-type, aantal DIMM-slots, capaciteit, moederbord- en PSU-formaat, GPU-lengte, aanbevolen GPU-voeding, koeler-socket, luchthoogte of radiatorformaat. Vul de gecontroleerde fabrikantenspecificaties zelf in. Onbekend blijft onbekend; dit is geen volledige garantie voor BIOS, QVL, vermogensspieken, kabels of fysieke combinaties.
- Stel een budget in EUR in. Alleen geplande upgrades tellen mee. Beschikbare actuele aanbiedingen hebben voorrang; bekende geleverde prijzen worden gesorteerd vóór prijzen met onbekende verzending. Bij ontbreken van een aanbieding kan een reserveprijs worden gebruikt. Oude metingen zijn gedateerd, en bij meerdere stuks worden geen verzendkosten verzonnen. Het totaal en resterende budget zijn schattingen.
- Bestaande prijsvergelijker: sorteer ook op productprijs inclusief bekende verzending. Onbekende verzendkosten worden nooit als nul berekend.
- De configuratie staat in een nieuwe `upgrade/build.json` SQLite-sleutel; alle oudere sleutels blijven intact. Geen nieuwe npm-packages of database-migratie nodig.

## Nieuw in v1.1.0 — Smart Gaming

- **Prijsalarmen:** kies een Steam-game (EUR of UAH) of hardwareonderdeel (EUR), stel een doelprijs in, wijzig, pauzeer of verwijder het alarm. Ook direct vanuit Steam en de vergelijker. Het alarm werkt op daadwerkelijke metingen van vandaag, bij hardware alleen op voorraad/bestelbaar, zonder verzending. Geen alarm bij ontbrekende, oude of onbekende metingen. Een nieuwe melding volgt bij de eerste doelprijs of wanneer de prijs na een hogere meting opnieuw het doel bereikt. Een dag met ontbrekende meting heractiveert het alarm niet. De bestaande dagelijkse prijscontrole blijft gelden; handmatige hardwaremetingen en imports worden ook gecontroleerd.
- **Historisch laagste gemeten prijs:** per Steam-valuta en hardwareonderdeel, over alle beschikbare lokale dagbestanden plus de geïmporteerde geschiedenis. Niet hetzelfde als de wereldwijde laagste prijs ooit; eerder niet opgeslagen metingen zijn niet beschikbaar. De 7/30/90-daagse grafieken blijven bestaan.
- **Meldingencentrum:** nieuwe prijsalarmen, ongelezen teller, directe bronlink en markeren als gelezen (per melding of alles). Alleen dashboardmeldingen; geen e-mail, push of automatische aankopen. De teller wordt elke minuut bijgewerkt als het dashboard openstaat.
- **Server-side claimhistorie:** CSV-import via dezelfde bestaande pagina, samengevoegd zonder duplicaten. Bestaande claims uit de browser op dezelfde domeinnaam/origin worden automatisch geïmporteerd zodra die browser v1.1.0 opent; de oorspronkelijke lokale kopie blijft behouden. Open het dashboard één keer op elk apparaat/browser met oude claims. Bij afwijkende domeinnaam of browser exporteer het CSV-bestand opnieuw. Een import in meerdere batches kan gedeeltelijk slagen; importeer bij een fout hetzelfde bestand nogmaals. Maximaal 50.000 unieke claims; geen stille verwijdering.
- **Instellingen:** persoonlijke standaard Steam-valuta, startpagina, alle prijsalarmen in-/uitschakelen, links naar de bestaande lijstnamen en bronnenstatus. Geen wijzigingen in het bestaande schema van .env.
- Alle nieuwe data staan onder aparte `smart/*`-sleutels in dezelfde SQLite-database. Geen reset, geen destructive migratie, geen extra npm-packages. Bestaande API-routes en vier briefings zijn behouden.

## Upgraden vanaf v1.0.0 t/m v1.3.0 (bestaande VPS)

Dit is een upgrade, geen nieuwe installatie. Download of clone de nieuwe broncode in een **aparte map**. De openbare GitHub-repository bevat geen persoonlijke `catalog.json`, `seed.json`, `seed-steam.json`, `private-defaults.json`, `.env` of database. De privé-ZIP bevat de oorspronkelijke privéseedbestanden voor een eventuele eerste installatie. Op een bestaande VPS is de database leidend.

```bash
# Haal de openbare broncode naar een aparte map op (of pak de ZIP daar uit).
git clone https://github.com/Bendemen-Studios/Petrov-Gaming-Dashboard.git /tmp/petrov-v140
SRC=/tmp/petrov-v140
# Voor de ZIP: SRC=/tmp/petrov-v140/petrov-gaming-vps

# Stop ook de optionele claimer als die draait, vóór de databasebackup:
# pm2 stop petrov-claimer
# Kies één procesbeheerder:
pm2 stop petrov-gaming
# OF: sudo systemctl stop petrov-gaming

cd /opt/petrov-gaming  # vervang door jouw werkelijke pad
umask 077
tar -czf "$HOME/petrov-gaming-backup-$(date +%Y%m%d-%H%M%S).tar.gz" .

# Installeer alleen programmabestanden; bewaar .env, data en eigen catalogus.
cp "$SRC"/{server.mjs,logic.mjs,smart.mjs,upgrade.mjs,gamescom.mjs,assistant.mjs,assistant-mcp.mjs,collectors.mjs,storage.mjs,dashboard.html,package.json,README.md,.gitignore} .
mkdir -p claimer
cp "$SRC"/claimer/{core.mjs,discovery.mjs,browser.mjs,worker.mjs,package.json} claimer/
cp "$SRC"/deploy/claimer.ecosystem.cjs deploy/
cp "$SRC"/test/*.test.mjs test/
npm test
# Ga alleen verder als alle tests slagen.

pm2 restart petrov-gaming
# Indien de claimer voorheen actief was: pm2 restart petrov-claimer
pm2 logs petrov-gaming --lines 50
# OF: sudo systemctl start petrov-gaming
```

**Behoud** de bestaande `.env`, `data/`, eigen `catalog.json`, eventuele privéseedbestanden, proxyconfiguratie en bestandsrechten. Controleer dat `STEAM_ID` in je bestaande .env staat; de openbare code bevat geen persoonlijke SteamID als standaard. Als DATABASE_PATH buiten de installatiemap staat, maak met de service gestopt óók daarvan een back-up inclusief eventuele WAL/SHM-bestanden. Controleer alle bestaande pagina's en de nieuwe PC Upgrade-pagina. Voor rollback stop de service, herstel alleen de oude programmabestanden en start weer; laat de database ongemoeid als je nieuwe data wilt behouden.

## 1. Installeren op Ubuntu 24.04

Kies een vrije hostnaam en poort; 2088 is standaard. Installeer Node.js 22.13 of nieuwer met je normale Node-installatiemethode en controleer met `node -v`. Pak deze ZIP uit naar een eigen directory, bijvoorbeeld `/opt/petrov-gaming`, en ga naar die directory. Gebruik bij voorkeur een aparte niet-root gebruiker met schrijfrechten op data/.

```bash
cd /opt/petrov-gaming
cp .env.example .env
chmod 600 .env
openssl rand -hex 24
nano .env
```
Zet de gegenereerde waarde als ADMIN_PASSWORD, gebruik ADMIN_USER naar keuze, en stel `PUBLIC_ORIGIN=https://gaming.jouwdomein.nl` in zodra HTTPS draait (geen slash achter de domeinnaam). Voor lokale tests kun je de standaard localhost-origin behouden. Start via:
```bash
npm test
npm start
```
Node bindt uitsluitend aan 127.0.0.1. Open poort 2088 **niet** publiek. De browser toont een HTTP Basic-login; gebruik die uitsluitend achter HTTPS. Het wachtwoord staat lokaal in je .env en niet in de ZIP als werkend geheim.

## 2. Ollama

Gebruik je bestaande Ollama-installatie of volg https://docs.ollama.com/quickstart. Op dezelfde VPS:
```bash
ollama pull qwen2.5:7b
ollama list
curl http://127.0.0.1:11434/api/tags
```
Kies desgewenst een kleiner beschikbaar lokaal model (bijvoorbeeld qwen2.5:3b) als je VPS weinig RAM heeft. Vul het exacte model uit `ollama list` in bij OLLAMA_MODEL. Gebruik geen :cloud-model. Als Ollama op een andere machine draait, zet OLLAMA_URL op het interne VPN- of LAN-adres en beveilig de verbinding; exposeer Ollama-poort 11434 nooit rechtstreeks op internet. Het dashboard werkt ook zonder Ollama, maar de AI-chat en AI-samenvatting zijn dan niet beschikbaar.

## 3. Achtergrondproces (kies één)

Met bestaande PM2-installatie:
```bash
cd /opt/petrov-gaming
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup
# Voer het door PM2 getoonde startup-commando uit.
pm2 logs petrov-gaming --lines 50
```
Of systemd: maak een aparte petrov-gaming-gebruiker, geef die read toegang tot /opt/petrov-gaming en eigenaarrechten op data/, controleer Node-pad in deploy/petrov-gaming.service, kopieer het unit-bestand naar /etc/systemd/system en schakel het in. Gebruik geen PM2-cluster of tweede schedulerproces.

## 4. Nginx en HTTPS

Maak eerst DNS A/AAAA aan voor je gekozen domein. Controleer bestaande reverse proxies en serverblokken. Neem `deploy/nginx.conf` over, vervang de domeinnaam en gebruik de gekozen backendpoort. Controleer eerst:
```bash
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d gaming.jouwdomein.nl
```
Zet PUBLIC_ORIGIN in .env op de definitieve HTTPS URL en herstart PM2. Gebruik de HTTP-versie niet voor het wachtwoord. De browser wordt door Basic auth beschermd en schrijfacties vereisen dezelfde origin. De SQLite database staat achter de backend, buiten de webroot. Zet eventueel IP-limiet of VPN op de proxy. Houd Nginx op de server zelf als TLS-terminator.

## 5. Wensenlijsten en bronnen

Vul je eigen 17-cijferige SteamID in bij STEAM_ID in .env (in de privé-ZIP is een persoonlijke standaard beschikbaar). Zet eventueel de twee door jou gedeelde Megekko-links in .env (MEGEKKO_LIST_45024 en MEGEKKO_LIST_53757); de app probeert ze dagelijks te synchroniseren. Een geblokkeerde, lege of onvolledig leesbare lijst vervangt nooit de bestaande lijst. Voor nieuwe producten worden unieke fabrikantcode en productlink gecontroleerd; voeg alternatieve webshops met exacte productlink toe in catalog.json; zet PREFER_FILE_CATALOG=1 voor één herstart en daarna terug op 0. De openbare repository bevat een lege catalog.example.json; kopieer deze als catalog.json en voeg desgewenst exacte producten toe. In de privé-ZIP is de eerdere persoonlijke catalogus behouden. Een voorbeeld van een productobject: {"sku":"123456","mpn":"EXACT-MPN","list":"45024","name":"Onderdeel","category":"Hardware","reference":null,"sources":[{"shop":"Winkel","url":"https://example.com/product"}]}. Nieuwe modellen kunnen ook via dat bestand worden toegevoegd. Niet alle nieuwe webshops hebben gestructureerde productinformatie; voeg dan alleen na verificatie handmatig een gedateerde aanbieding toe via de API, zie hieronder. Automatische bronnen kunnen wijzigen of blokkeren; geen omzeiling.

Steam-wensenlijst: publieke Steam endpoints IWishlistService/GetWishlist en IStoreBrowseService/GetItems; Epic: openbare promotiefeed; GamerPower API: extra kandidaat-giveaways, als ongeverifieerd gelabeld; nieuws: SCS, Steam en hardware/RAM feeds waar beschikbaar. Gamescom: officiële ticket-, voucher-, evenement- en hotelpagina; datum-specifieke hotelprijzen alleen via geverifieerde metingen. Geen scraping achter een login.

## 6. API, import en back-up

De UI heeft lees- en schrijfroutes. Externe schrijfacties vereisen zowel Basic auth als een aparte IMPORT_TOKEN van ten minste 24 tekens. Stel optioneel een random waarde in .env in. Voorbeeld handmatige prijsimport (gebruik echte metingen, nooit voorbeeldprijzen als werkelijke prijs):
```bash
curl -u ben -H "X-Petrov-Token: JE_IMPORT_TOKEN" -H 'Content-Type: application/json' \
  -X POST https://gaming.jouwdomein.nl/api/manual-prices --data @verified-offers.json
```
Formaat: {"date":"YYYY-MM-DD","offers":[{"sku":"...","shop":"...","price":123.45,"stock":"Op voorraad","url":"https://..."}]}. Geldige stock: "Op voorraad", "Bestelbaar", "Uitverkocht", "Onbekend". Optionele shipping in EUR. Gebruik de bekende SKU en exacte fabrikantvariant.
Dezelfde API gebruikt /mcp voor compatibele JSON-RPC tools, maar deze self-hosted endpoint is **niet automatisch gekoppeld aan ChatGPT**. Een toekomstige afzonderlijke, beveiligde koppeling vereist een passende app-/OAuth-integratie. De lokale Ollama-routes hebben geen ChatGPT nodig. Geen transfers naar sites/LLM-clouds.
Back-up de SQLite-database via `sqlite3 data/dashboard.sqlite ".backup 'dashboard-backup.sqlite'"` (of stop de service en maak een kopie van data plus .env), met beperkte bestandsrechten. Bewaar catalog.json en eventuele privéseedbestanden. Zet deze nooit in een openbare Git-repository, net als de database en .env; .gitignore beschermt deze lokale bestanden.

## Testen
`npm test` voert unit-tests en een lokale HTTP-integratietest uit met een gesimuleerde Ollama API. Daarnaast worden smart-prijsalarmen, historische minima, claimimport, instellingen en nieuwe API-authenticatie getest. Test de echte Ollama-installatie op jouw VPS zelf met de AI-assistent. Geen toegang tot jouw VPS gebruikt; niets geïnstalleerd of gemigreerd op de server.
