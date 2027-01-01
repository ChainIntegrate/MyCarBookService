// The words of CarTrace's privacy notice (privacy.html) and terms of service (termini.html), in Italian and English.
// Modelled on the ChainIntegrate Account's notice and terms (up-onboarding, web/privacy.js and web/termini.js): same
// controller, contacts, log retention and rights. Like every client page, they never name the technology underneath
// (scripts/build-site.js refuses one that does): the public record is described by what it does. The account's own
// notice, linked from here, names it.
//
// When the processing changes (new data, new third parties, the owners' app, the business area), this file, its date
// and docs/PRIVACY.md change together.
const ME = `<a href="https://www.linkedin.com/in/simone-cavalletti" rel="noopener">Simone Cavalletti</a>`;
const ACC_PRIVACY = "https://account.chainintegrate.it/privacy.html";
const ACC_TERMS = "https://account.chainintegrate.it/termini.html";

module.exports = {
  it: {
    legalUpdated: "Ultimo aggiornamento: 1 gennaio 2027 (assicurazione, bollo e scadenze, correzioni, la storia in PDF; il 29 dicembre 2026: le persone che usano un'auto; il 20 dicembre: le foto nelle voci del libretto, la ricerca per nome di chi riceve un'auto, il libretto tenuto aperto sul dispositivo).",
    legalBack: "Torna a CarTrace",
    footerPrivacy: "Privacy",
    footerTerms: "Termini di servizio",

    // ------------------------------------------------------------------ privacy
    pvTitle: "Informativa sulla privacy · CarTrace",
    pvDescription: "Come CarTrace tratta i dati: cosa resta sui tuoi dispositivi, cosa è cifrato, cosa diventa pubblico, per quanto tempo e quali sono i tuoi diritti.",
    pvH1: "Informativa sulla privacy",
    pvSub: `Riguarda CarTrace (cartrace.chainintegrate.it): il libretto digitale dei privati, l'area delle aziende e i servizi che li fanno funzionare. Per entrare in CarTrace usi il tuo ChainIntegrate Account, che ha la sua <a href="${ACC_PRIVACY}" rel="noopener">informativa</a>. Le condizioni d'uso sono nei <a href="termini.html">termini di servizio</a>.`,
    pv1t: "1 · In breve",
    pv1: `<ul>
      <li><b>Il telaio non viene mai pubblicato.</b> Dal numero di telaio (VIN) il servizio calcola un codice anonimo dell'auto, con una chiave segreta di ChainIntegrate. Il telaio non viene conservato né scritto nei registri.</li>
      <li><b>I contenuti sono cifrati prima di lasciare il tuo dispositivo.</b> Lavori, chilometri, importi, targa, foto e documenti vengono cifrati sul tuo computer o telefono. Le chiavi per aprirli restano a te, alle persone a cui fai vedere la storia di un'auto e, per i loro interventi, alle aziende: ChainIntegrate non le ha e non può leggere i contenuti.</li>
      <li><b>Alcune informazioni sono pubbliche e permanenti</b> (punto 5): per esempio che esiste un'auto con un certo codice anonimo, quale account la tiene, quando sono state aggiunte voci e interventi e da quale azienda.</li>
      <li>Un solo cookie tecnico, per restare collegato. Nessuna pubblicità, nessun tracciamento, nessuna statistica d'uso.</li>
    </ul>`,
    pv2t: "2 · Chi è il titolare",
    pv2: `Per il libretto dei privati il titolare del trattamento è <b>${ME}</b>, che offre i suoi servizi con il nome <b>ChainIntegrate</b> e gestisce CarTrace. Contatti per la privacy e per ogni richiesta: <b>info@chainintegrate.it</b>. Non è stato nominato un responsabile della protezione dei dati (non è obbligatorio per questa attività).<br><br>
    Per gli interventi che un'azienda (officina, concessionario, centro revisione…) registra sulle auto dei suoi clienti, <b>titolare è l'azienda</b>; ChainIntegrate tratta quei dati per suo conto, come responsabile del trattamento, secondo l'accordo con l'azienda.`,
    pv3t: "3 · Cosa resta sui tuoi dispositivi",
    pv3: `<ul>
      <li>Le chiavi che aprono i dati delle tue auto, protette dal tuo ChainIntegrate Account; per le aziende, la chiave dei dati del registro, protetta dalla password scelta dall'azienda e dal suo codice di recupero.</li>
      <li>La chiave del tuo accesso, custodita dall'estensione o dall'app ChainIntegrate Account (vedi la loro informativa).</li>
      <li>Se scegli di tenere aperto il libretto su quel dispositivo: la chiave del libretto già aperta, in una forma che il browser usa ma non lascia copiare, e ciò che stai scrivendo (con le foto già ricodificate), per al massimo 12 ore. Così, se il telefono chiude la pagina, la ritrovi com'era. Non lasciano mai il dispositivo; con "Esci" vengono cancellati subito. Su un dispositivo che usano anche altri, non scegliere questa opzione.</li>
      <li>Una copia dei file cifrati già letti (schede, voci, foto), per aprirli più in fretta: restano cifrati come nell'archivio, e con "Esci" vengono cancellati.</li>
      <li>I file che crei tu: la storia dell'auto in PDF e i promemoria per il calendario. Nascono sul tuo dispositivo e non passano da noi. <b>Non sono cifrati</b>: chi li apre li legge, e se li mandi a qualcuno o li salvi altrove decidi tu a chi arrivano.</li>
      <li>La lingua scelta.</li>
    </ul>`,
    pv4t: "4 · Cosa riceve ChainIntegrate, e perché",
    pv4: `<ul>
      <li><b>Quando entri</b>: l'indirizzo del tuo account e la firma del messaggio di accesso. Il servizio verifica la firma e chiede al servizio degli account che l'account sia un ChainIntegrate Account con CarTrace attivo (lo chiede di nuovo, al più ogni ora, prima di salvare); poi ti dà un cookie tecnico di sessione, valido al massimo 7 giorni. Base giuridica: esecuzione del servizio richiesto (art. 6.1.b GDPR).</li>
      <li><b>Quando aggiungi un'auto</b>: il numero di telaio, solo per calcolare il codice anonimo e rispondere subito. Non viene salvato, né scritto nei registri del server. Base: esecuzione del servizio.</li>
      <li><b>Quando salvi una voce o una foto</b>: solo il contenuto già cifrato dal tuo dispositivo. Il servizio controlla che sia davvero cifrato (rifiuta tutto ciò che arriva in chiaro), lo mette nell'archivio dei file (punto 5) e annota l'indirizzo dell'account, il tipo di file, la dimensione e la data, per i limiti d'uso e per la pulizia dei file mai usati. Base: esecuzione del servizio.</li>
      <li><b>Le foto</b> (fino a 3 per voce, per esempio la fattura o lo scontrino; per ora solo immagini, non PDF): prima di lasciare il tuo dispositivo vengono ricodificate, così perdono la posizione, il modello del telefono, la data di scatto e gli altri dati nascosti, e poi cifrate con la chiave dell'auto. Fotografa solo ciò che serve: evita documenti con dati di altre persone.</li>
      <li><b>Assicurazione, bollo e scadenze</b>: compagnia, polizza, garanzie, spesa e date sono cifrate come le altre voci; il server non conosce le tue scadenze e non può mandarti avvisi: li calcola il tuo dispositivo. I dati dell'assicurazione hanno una chiave a parte: se vendi l'auto non passano a chi la compra, nemmeno con le altre voci. Passano a chi fai vedere tutta la storia; chi vede solo le sue voci riceve, cifrate, solo le date delle scadenze. Base: esecuzione del servizio.</li>
      <li><b>Le correzioni</b>: una voce sigillata non si può cancellare; la correzione si aggiunge, cifrata, e il valore originale resta leggibile per te e per chi può leggere la storia, con il motivo.</li>
      <li><b>Quando cerchi chi riceve un'auto</b>: il nome che scrivi, che il server di CarTrace cerca nell'indice pubblico dei profili degli account (punto 8), e l'elenco dei risultati, con l'indicazione di chi ha già un libretto CarTrace. Nulla viene conservato. Base: esecuzione del servizio.</li>
      <li><b>Quando confermi un'operazione</b> (aggiungere un'auto, una voce, offrirla o riceverla): la invia il servizio degli account (vedi la sua informativa). Per le aziende, gli interventi firmati vengono inviati dal servizio di CarTrace, che annota registro, tipo di operazione, riferimento e data. Base: esecuzione del servizio e legittimo interesse alla sicurezza (art. 6.1.f).</li>
      <li><b>Quando fai usare un'auto a un'altra persona</b>: quale account hai invitato, a quale auto, cosa può vedere e se ha accettato; le voci e le foto che ti manda, cifrate, in attesa che tu le confermi o le rifiuti. Il server sa chi le ha mandate e quando, non cosa contengono. Base: esecuzione del servizio.</li>
      <li><b>L'indirizzo IP</b>: il servizio lo usa per limitare le richieste ripetute, solo in memoria, per circa un minuto; il server web lo registra come per ogni sito (punto 7). Base: legittimo interesse alla sicurezza.</li>
    </ul>Non usiamo i dati per altri scopi, non li vendiamo e non facciamo profilazione.`,
    pv5t: "5 · Cosa diventa pubblico",
    pv5: `Le operazioni di CarTrace vengono scritte in un <b>archivio pubblico e permanente</b>: un registro condiviso, di cui una rete pubblica di server indipendenti, in diversi paesi, conserva copie identiche. Nessuno, nemmeno ChainIntegrate, può modificarlo o cancellarlo. È ciò che rende la storia dell'auto impossibile da riscrivere. In questo archivio sono leggibili da chiunque:<ul>
      <li>il codice anonimo dell'auto (dal codice non si risale al telaio senza la chiave segreta di ChainIntegrate) e il suo stato: certificata, sostituita, contestata, con le decisioni di ChainIntegrate su un'auto contestata;</li>
      <li>quale account tiene l'auto, e le offerte e i passaggi tra account. Un account può avere un nome e un'immagine pubblici, scelti dal suo titolare;</li>
      <li>quante voci e quanti interventi ha l'auto, e quando sono stati aggiunti;</li>
      <li>quale azienda ha registrato un intervento e con quale ruolo (officina, concessionario…): di un'azienda si vede quindi l'elenco dei codici anonimi delle auto su cui ha lavorato, con le date;</li>
      <li>per ogni voce e intervento, un sigillo dei chilometri (il valore non è leggibile, ma chi riceve la storia può verificare che non sia stato cambiato) e il riferimento al contenuto cifrato.</li>
    </ul>Non sono pubblici, perché cifrati: telaio, targa, chilometri, tipo di lavori, importi, note, foto e documenti.<br><br>
    <b>L'archivio dei file.</b> Schede, voci e foto, una volta cifrate, vanno nell'archivio dei file di ChainIntegrate. È un archivio condiviso: ogni file ha un indirizzo ricavato dal suo contenuto, chiunque conosca quell'indirizzo può scaricarlo, e altri server della stessa rete possono conservarne una copia. Per questo ci mettiamo solo file cifrati: chi li scarica ottiene dati illeggibili senza le chiavi, che restano a te e a chi scegli tu. ChainIntegrate può togliere un file dal proprio archivio, ma non può garantire che sparisca da eventuali copie altrui, che restano comunque illeggibili.<br><br>
    Se preferisci discrezione, usa per le tue auto un account con un nome neutro e senza immagine.`,
    pv6t: "6 · Chi può leggere cosa",
    pv6: `<ul>
      <li><b>Tu</b>, proprietario: la scheda e le voci delle tue auto, e gli interventi che le aziende ti consegnano.</li>
      <li><b>Chi usa la tua auto su tuo invito</b>: tutta la storia, oppure solo marca, modello, targa, ultimi chilometri e le proprie voci, come scegli tu. Se vedeva tutta la storia e lo togli, ti chiediamo di confermare la rimozione: una volta confermata, non può più leggere ciò che aggiungi da quel momento. Quello che ha già potuto leggere resta leggibile per lui. Nelle voci che confermi resta il nome del suo account, che vede anche chi riceve la storia da te.</li>
      <li><b>Un'azienda</b>: i propri interventi; quelli di altri solo se glieli condividi tu.</li>
      <li><b>Un compratore, un perito, un'assicurazione</b>: solo ciò che condividi tu, con un link che scegli tu (tutta la storia, un periodo, senza importi o documenti).</li>
      <li><b>ChainIntegrate</b>: le informazioni pubbliche del punto 5, non i contenuti.</li>
    </ul>Quando vendi l'auto, la storia la segue; le tue voci personali passano al compratore solo se lo scegli tu.`,
    pv7t: "7 · Per quanto tempo",
    pv7: `<ul>
      <li>I file cifrati restano nell'archivio di ChainIntegrate finché il servizio esiste, anche se un'azienda chiude o non rinnova: la storia della tua auto non si perde. Se il servizio chiude, lo comunichiamo con almeno 60 giorni di anticipo, per permetterti di scaricare i tuoi dati.</li>
      <li>Un file caricato per una voce che poi non hai sigillato (per esempio se hai annullato la conferma) può essere tolto dall'archivio dopo 48 ore.</li>
      <li>Le voci mandate da chi usa la tua auto: le foto finché non confermi, rifiuti o chi le ha mandate le ritira; il testo cifrato resta sul server per chi l'ha scritto finché usa l'auto. Quando l'auto passa a un altro account si cancella tutto. Le copie di sicurezza del server durano 30 giorni.</li>
      <li>L'elenco dei file archiviati (punto 4) e il registro delle operazioni inviate per le aziende: finché il servizio è attivo; le operazioni inviate, nel dettaglio, 7 giorni.</li>
      <li>I contatori dei limiti d'uso: un giorno. Il cookie di sessione: al massimo 7 giorni, o finché esci.</li>
      <li>I registri tecnici dei server (eventi dei servizi, che non contengono contenuti né telai) e quelli del server web (indirizzo IP di chi apre il sito): al massimo 30 giorni.</li>
      <li>Ciò che è scritto nell'archivio pubblico (punto 5) è permanente.</li>
    </ul>`,
    pv8t: "8 · Con chi parla il servizio",
    pv8: `<ul>
      <li><b>Il servizio degli account</b> di ChainIntegrate (account.chainintegrate.it), per verificare che chi entra abbia un ChainIntegrate Account e per inviare le operazioni che confermi.</li>
      <li><b>I server di ChainIntegrate</b> che leggono e scrivono l'archivio pubblico e conservano i file cifrati. Le pagine di CarTrace leggono l'archivio passando dal server di CarTrace: il tuo indirizzo IP non arriva ad altri.</li>
      <li><b>L'indice pubblico dei profili degli account</b> (lo stesso usato dai visualizzatori dei profili), per trovare per nome chi riceve un'auto: riceve il nome cercato dal server di CarTrace, non il tuo indirizzo IP.</li>
      <li><b>Un fornitore di hosting</b>, che custodisce i server per conto di ChainIntegrate senza accedere ai dati.</li>
      <li><b>La posta elettronica</b>: avvisi tecnici a ChainIntegrate, e alle aziende l'avviso quando inizia la cessione del loro registro, agli indirizzi che l'azienda ha indicato. Nessun contenuto delle auto.</li>
    </ul>`,
    pv9t: "9 · I tuoi diritti, e cosa si può cancellare",
    pv9: `Secondo il Regolamento UE 2016/679 (GDPR) puoi chiedere l'accesso ai dati che ti riguardano, la rettifica, la cancellazione, la limitazione, la portabilità (l'esportazione della storia), o opporti al trattamento basato sul legittimo interesse, scrivendo a info@chainintegrate.it con l'indirizzo del tuo account. Rispondiamo entro un mese. Per i dati che un'azienda ha registrato sulla tua auto puoi rivolgerti anche direttamente all'azienda.<br><br>
    <b>Cosa si può cancellare</b>: con "Cancella i miei dati" le chiavi delle tue auto vengono distrutte sui tuoi dispositivi e i file cifrati tolti dall'archivio di ChainIntegrate: i contenuti diventano illeggibili per sempre, anche per chi ne avesse una copia. <b>Cosa non si può cancellare</b>: le informazioni dell'archivio pubblico (punto 5), che nessuno può togliere. Se questo basti a soddisfare una richiesta di cancellazione è una questione discussa: per questo ti chiediamo di non scrivere mai dati di altre persone nelle note.<br><br>
    Puoi presentare reclamo al Garante per la protezione dei dati personali (garanteprivacy.it).`,
    pv10t: "10 · Minori e modifiche",
    pv10: `Il libretto è pensato per chi ha almeno 18 anni. Se questa informativa cambia, cambia la data in alto; le versioni precedenti restano nella cronologia del codice pubblico del servizio.`,

    // ------------------------------------------------------------------ terms
    tmTitle: "Termini di servizio · CarTrace",
    tmDescription: "Le condizioni d'uso di CarTrace: il libretto gratuito dei privati, i registri delle aziende, cosa resta e per quanto.",
    tmH1: "Termini di servizio",
    tmSub: `Valgono per CarTrace (cartrace.chainintegrate.it). Per entrare usi il tuo ChainIntegrate Account, con i suoi <a href="${ACC_TERMS}" rel="noopener">termini</a>, che restano validi. Come trattiamo i dati è scritto nell'<a href="privacy.html">informativa sulla privacy</a>.`,
    tm1t: "1 · Chi offre il servizio",
    tm1: `CarTrace è offerto da <b>${ME}</b>, con il nome <b>ChainIntegrate</b> (di seguito "ChainIntegrate"). Contatti: info@chainintegrate.it.`,
    tm2t: "2 · Cosa offre",
    tm2: `<ul>
      <li><b>Per i privati</b>: il libretto digitale delle proprie auto, <b>gratuito, fino a 10 auto</b>, su invito: la scheda dell'auto, le proprie voci (rifornimenti, lavori, chilometri, foto, documenti), gli interventi ricevuti dalle aziende, il passaggio dell'auto a un altro account, la condivisione della storia.</li>
      <li><b>Per le aziende</b> (officine, carrozzerie, gommisti, concessionari, case auto, flotte, centri revisione): un registro dell'azienda per firmare gli interventi, i telefoni dello staff, e per concessionari e case auto il libretto certificato delle auto. Il registro è attivo fino a una data e si rinnova ogni anno, alle condizioni concordate con ChainIntegrate.</li>
      <li>Il costo tecnico di ogni operazione è a carico di ChainIntegrate, entro i limiti del punto 7.</li>
    </ul>`,
    tm3t: "3 · Il libretto gratuito è per uso personale",
    tm3: `Il libretto gratuito serve a seguire le auto tue o della tua famiglia. Chi tiene auto per lavoro (commercio di auto, noleggio, flotte aziendali) usa un registro dell'azienda. Oltre le 10 auto, il servizio non accetta nuove auto nel libretto gratuito.`,
    tm4t: "4 · Cosa scrivi tu",
    tm4: `<ul>
      <li>Ciò che registri deve essere vero: un intervento firmato da un'azienda dichiara un lavoro fatto e i chilometri letti in quel momento. Ne risponde chi lo firma.</li>
      <li>Nelle note e nelle foto non mettere dati di altre persone (nomi, telefoni, indirizzi) né contenuti illeciti o di cui non hai i diritti.</li>
      <li>Voci e interventi non si cancellano e non si modificano: si correggono con una nuova versione o, per un'azienda, con una correzione firmata, e la versione precedente resta nella storia. È ciò che rende la storia affidabile.</li>
    </ul>`,
    tm5t: "5 · Le auto, i passaggi e le contestazioni",
    tm5: `<ul>
      <li>Un'auto passa a un altro account solo se il proprietario la offre e chi la riceve accetta. Nessuno può mandarti un'auto senza il tuo sì.</li>
      <li>Il libretto certificato emesso da un concessionario o da una casa auto prevale su quelli creati dai privati per la stessa auto, che restano nella storia come sostituiti.</li>
      <li>Se due libretti riguardano la stessa auto e non è chiaro quale sia quello giusto, decide ChainIntegrate dopo una verifica (per esempio sul libretto di circolazione). Ogni decisione resta scritta nella storia dell'auto. ChainIntegrate non legge i contenuti per decidere.</li>
    </ul>`,
    tm6t: "6 · I registri delle aziende",
    tm6: `<ul>
      <li>Il registro è dell'azienda: ChainIntegrate lo crea su richiesta e ne fissa la data di fine. L'azienda crea la propria chiave dei dati al primo accesso e ne custodisce la password e il codice di recupero: <b>ChainIntegrate non può recuperarli</b>.</li>
      <li>Alla data di fine, se non rinnovato, il registro smette di registrare nuovi interventi. Tutto ciò che è già registrato resta: l'azienda continua a leggerlo e a esportarlo, e i proprietari delle auto conservano ciò che hanno ricevuto.</li>
      <li>La cessione del registro a un altro account si completa solo dopo 3 giorni e si può annullare nel frattempo; ChainIntegrate avvisa gli indirizzi indicati dall'azienda.</li>
      <li>L'azienda autorizza e revoca i telefoni del suo staff e risponde di ciò che firmano.</li>
    </ul>`,
    tm7t: "7 · Uso corretto e limiti",
    tm7: `Il servizio ha limiti d'uso giornalieri, per account, per registro e complessivi. ChainIntegrate può rifiutare o sospendere le operazioni di un account o di un registro in caso di abuso, di uso contrario alla legge o a questi termini, o di rischio per la sicurezza, avvisando quando possibile. Ciò che è già registrato resta.`,
    tm8t: "8 · Conservazione e fine del servizio",
    tm8: `I file cifrati restano conservati finché il servizio esiste, anche se un'azienda chiude o non rinnova. Il servizio è in una fase iniziale ed è offerto così com'è, senza garanzia di disponibilità continua. Se dovesse chiudere, ChainIntegrate lo comunicherà con almeno 60 giorni di anticipo, salvo cause che non dipendono da lei, per permettere a tutti di esportare i propri dati. Ciò che è scritto nell'archivio pubblico resta anche dopo.`,
    tm9t: "9 · Responsabilità",
    tm9: `ChainIntegrate non verifica i lavori né i chilometri dichiarati: garantisce che ciò che è stato registrato, da chi e quando, non possa essere cambiato dopo. Nei limiti consentiti dalla legge, e salvo dolo o colpa grave, ChainIntegrate non risponde di danni dovuti a: contenuti registrati da altri, perdita delle chiavi, delle password o del codice di recupero, operazioni confermate da te o dal tuo staff, interruzioni di reti e servizi di terzi.`,
    tm10t: "10 · Modifiche e legge applicabile",
    tm10: `Se questi termini cambiano, cambia la data in alto; se non accetti le modifiche puoi smettere di usare il servizio, e ciò che hai registrato resta. Le versioni precedenti restano nella cronologia del codice pubblico del servizio. Questi termini sono regolati dalla legge italiana; per ogni controversia è competente il foro previsto dalla legge.`,
  },

  en: {
    legalUpdated: "Last updated: 1 January 2027 (insurance, road tax and deadlines, corrections, the story as a PDF; on 29 December 2026: people who use a car; on 20 December: photos in the logbook's entries, finding by name whoever receives a car, the logbook kept open on the device).",
    legalBack: "Back to CarTrace",
    footerPrivacy: "Privacy",
    footerTerms: "Terms of service",

    pvTitle: "Privacy policy · CarTrace",
    pvDescription: "How CarTrace handles data: what stays on your devices, what is encrypted, what becomes public, for how long, and your rights.",
    pvH1: "Privacy policy",
    pvSub: `Covers CarTrace (cartrace.chainintegrate.it): the private owners' logbook, the business area and the services behind them. You enter CarTrace with your ChainIntegrate Account, which has its own <a href="${ACC_PRIVACY}" rel="noopener">privacy policy</a>. The conditions of use are in the <a href="termini.html">terms of service</a>.`,
    pv1t: "1 · In short",
    pv1: `<ul>
      <li><b>The VIN is never published.</b> From the vehicle identification number the service computes an anonymous code for the car, with a secret key of ChainIntegrate. The VIN is neither kept nor written to any log.</li>
      <li><b>Contents are encrypted before they leave your device.</b> Work, mileage, amounts, plate, photos and documents are encrypted on your computer or phone. The keys that open them stay with you, with the people you let see a car's story and, for their own services, with the businesses: ChainIntegrate does not have them and cannot read the contents.</li>
      <li><b>Some information is public and permanent</b> (section 5): for example that a car with a given anonymous code exists, which account holds it, when entries and services were added and by which business.</li>
      <li>A single technical cookie, to keep you signed in. No ads, no tracking, no usage statistics.</li>
    </ul>`,
    pv2t: "2 · Who is responsible",
    pv2: `For the private owners' logbook the controller is <b>${ME}</b>, who offers his services as <b>ChainIntegrate</b> and runs CarTrace. Contact for privacy and any request: <b>info@chainintegrate.it</b>. No data protection officer has been appointed (not required for this activity).<br><br>
    For the services a business (workshop, dealer, inspection centre…) records on its customers' cars, <b>the business is the controller</b>; ChainIntegrate processes that data on its behalf, as processor, under its agreement with the business.`,
    pv3t: "3 · What stays on your devices",
    pv3: `<ul>
      <li>The keys that open your cars' data, protected by your ChainIntegrate Account; for businesses, the register's data key, protected by the password the business chooses and its recovery code.</li>
      <li>Your access's key, kept by the ChainIntegrate Account extension or app (see their policy).</li>
      <li>If you choose to keep the logbook open on that device: the logbook's key already opened, in a form the browser uses but does not let anyone copy, and what you are typing (with the photos already re-encoded), for at most 12 hours. So, if the phone closes the page, you find it as it was. They never leave the device; "Sign out" erases them at once. On a device others use too, do not choose this option.</li>
      <li>A copy of the encrypted files already read (details, entries, photos), to open them faster: they stay encrypted as in the archive, and "Sign out" erases them.</li>
      <li>The files you make: the car's story as a PDF and the calendar reminders. They are made on your device and do not pass through us. <b>They are not encrypted</b>: whoever opens them reads them, and if you send them to someone or save them elsewhere you decide whom they reach.</li>
      <li>The language you chose.</li>
    </ul>`,
    pv4t: "4 · What ChainIntegrate receives, and why",
    pv4: `<ul>
      <li><b>When you sign in</b>: your account's address and the signature of the sign-in message. The service checks the signature and asks the account service that the account is a ChainIntegrate Account with CarTrace active (asking again, at most hourly, before saving); then it gives you a technical session cookie, valid for at most 7 days. Legal basis: performing the service requested (Art. 6.1.b GDPR).</li>
      <li><b>When you add a car</b>: the VIN, only to compute the anonymous code and answer at once. It is not stored, nor written to the server's logs. Basis: performing the service.</li>
      <li><b>When you save an entry or a photo</b>: only the content already encrypted by your device. The service checks that it really is encrypted (it refuses anything in clear), puts it in the file archive (section 5) and notes the account's address, the kind of file, its size and the date, for the usage limits and to clean up files never used. Basis: performing the service.</li>
      <li><b>Photos</b> (up to 3 per entry, for example the invoice or the receipt; for now pictures only, no PDF): before they leave your device they are re-encoded, so they lose the location, the phone's model, the time taken and other hidden data, and then encrypted with the car's key. Photograph only what is needed: avoid documents with other people's data.</li>
      <li><b>Insurance, road tax and deadlines</b>: company, policy, covers, cost and dates are encrypted like the other entries; the server does not know your deadlines and cannot send you reminders: your device works them out. The insurance details have a key of their own: if you sell the car they do not pass to whoever buys it, not even with the other entries. They pass to whoever you show the whole story to; whoever sees only their own entries receives, encrypted, only the deadlines' dates. Basis: performing the service.</li>
      <li><b>Corrections</b>: a sealed entry cannot be deleted; the correction is added, encrypted, and the original value stays readable for you and for whoever can read the story, with the reason.</li>
      <li><b>When you look for whoever receives a car</b>: the name you type, which CarTrace's server looks up in the public index of the accounts' profiles (section 8), and the list of results, showing who already has a CarTrace logbook. Nothing is kept. Basis: performing the service.</li>
      <li><b>When you confirm an operation</b> (adding a car or an entry, offering or receiving a car): the account service sends it (see its policy). For businesses, signed services are sent by CarTrace's service, which notes the register, the kind of operation, a reference and the date. Basis: performing the service and the legitimate interest in security (Art. 6.1.f).</li>
      <li><b>When you let another person use a car</b>: which account you invited, to which car, what it may see and whether it accepted; the entries and photos it sends you, encrypted, waiting for you to confirm or refuse them. The server knows who sent them and when, not what they hold. Basis: performing the service.</li>
      <li><b>The IP address</b>: the service uses it to limit repeated requests, in memory only, for about a minute; the web server logs it as for any site (section 7). Basis: legitimate interest in security.</li>
    </ul>The data is used for nothing else, never sold, and there is no profiling.`,
    pv5t: "5 · What becomes public",
    pv5: `CarTrace's operations are written to a <b>public, permanent archive</b>: a shared record kept in identical copies by a public network of independent servers in several countries. Nobody, ChainIntegrate included, can change or delete it. This is what makes the car's story impossible to rewrite. In this archive anyone can read:<ul>
      <li>the car's anonymous code (the code does not lead back to the VIN without ChainIntegrate's secret key) and its status: certified, replaced, disputed, with ChainIntegrate's decisions on a disputed car;</li>
      <li>which account holds the car, and the offers and handovers between accounts. An account may have a public name and picture, chosen by its holder;</li>
      <li>how many entries and services the car has, and when they were added;</li>
      <li>which business recorded a service and in which role (workshop, dealer…): for a business, then, the list of the anonymous codes of the cars it worked on, with the dates, is visible;</li>
      <li>for each entry and service, a seal of the mileage (the value cannot be read, but whoever receives the story can check it was not changed) and the reference to the encrypted content.</li>
    </ul>Not public, because encrypted: VIN, plate, mileage, kind of work, amounts, notes, photos and documents.<br><br>
    <b>The file archive.</b> Details, entries and photos, once encrypted, go to ChainIntegrate's file archive. It is a shared archive: each file has an address derived from its content, anyone who knows that address can download it, and other servers of the same network may keep a copy. This is why we put only encrypted files there: whoever downloads them gets data that cannot be read without the keys, which stay with you and with whoever you choose. ChainIntegrate can remove a file from its own archive, but cannot guarantee it disappears from copies others may hold, which stay unreadable anyway.<br><br>
    If you prefer discretion, keep your cars in an account with a neutral name and no picture.`,
    pv6t: "6 · Who can read what",
    pv6: `<ul>
      <li><b>You</b>, the owner: your cars' details and entries, and the services businesses hand over to you.</li>
      <li><b>Whoever uses your car at your invitation</b>: the whole story, or only make, model, plate, latest mileage and their own entries, as you choose. If they saw the whole story and you remove them, we ask you to confirm the removal: once confirmed, they can no longer read what you add from then on. What they could already read stays readable for them. The entries you confirm keep the name of their account, which whoever receives the story from you sees too.</li>
      <li><b>A business</b>: its own services; other businesses' only if you share them.</li>
      <li><b>A buyer, an appraiser, an insurer</b>: only what you share, with a link you choose (the whole story, a period, without amounts or documents).</li>
      <li><b>ChainIntegrate</b>: the public information of section 5, not the contents.</li>
    </ul>When you sell the car, its story goes with it; your personal entries pass to the buyer only if you choose so.`,
    pv7t: "7 · For how long",
    pv7: `<ul>
      <li>The encrypted files stay in ChainIntegrate's archive as long as the service exists, even if a business closes or does not renew: your car's story is not lost. If the service closes, we will tell you at least 60 days in advance, so you can download your data.</li>
      <li>A file uploaded for an entry you then did not seal (for example if you cancelled the confirmation) may be removed from the archive after 48 hours.</li>
      <li>The entries sent by whoever uses your car: the photos until you confirm or refuse them, or their author withdraws them; the encrypted text stays on the server for its author while they use the car. When the car passes to another account all of it is erased. The server's backups last 30 days.</li>
      <li>The list of stored files (section 4) and the log of the operations sent for businesses: while the service runs; the operations sent, in detail, 7 days.</li>
      <li>The usage counters: one day. The session cookie: at most 7 days, or until you sign out.</li>
      <li>The servers' technical logs (the services' events, which hold no contents and no VINs) and the web server's logs (the IP address of whoever opens the site): at most 30 days.</li>
      <li>What is written to the public archive (section 5) is permanent.</li>
    </ul>`,
    pv8t: "8 · Who the service talks to",
    pv8: `<ul>
      <li><b>ChainIntegrate's account service</b> (account.chainintegrate.it), to check that whoever signs in has a ChainIntegrate Account and to send the operations you confirm.</li>
      <li><b>ChainIntegrate's servers</b> that read and write the public archive and keep the encrypted files. CarTrace's pages read the archive through CarTrace's server: your IP address reaches no one else.</li>
      <li><b>The public index of the accounts' profiles</b> (the one profile viewers use), to find by name whoever receives a car: it gets the name searched from CarTrace's server, not your IP address.</li>
      <li><b>A hosting provider</b>, which keeps the servers on ChainIntegrate's behalf without accessing the data.</li>
      <li><b>E-mail</b>: technical alerts to ChainIntegrate, and to businesses the alert when a handover of their register starts, at the addresses the business gave. No car contents.</li>
    </ul>`,
    pv9t: "9 · Your rights, and what can be deleted",
    pv9: `Under Regulation (EU) 2016/679 (GDPR) you can ask for access to the data about you, its rectification, erasure, restriction, portability (an export of the story), or object to processing based on legitimate interest, by writing to info@chainintegrate.it with your account's address. We answer within a month. For the data a business recorded on your car you can also turn to the business directly.<br><br>
    <b>What can be deleted</b>: with "Delete my data" your cars' keys are destroyed on your devices and the encrypted files removed from ChainIntegrate's archive: the contents become unreadable for good, even for anyone holding a copy. <b>What cannot be deleted</b>: the information of the public archive (section 5), which nobody can remove. Whether this is enough to satisfy an erasure request is debated: this is why we ask you never to write other people's data in the notes.<br><br>
    You can lodge a complaint with the Italian data protection authority (garanteprivacy.it).`,
    pv10t: "10 · Minors and changes",
    pv10: `The logbook is meant for people aged 18 or over. If this policy changes, the date at the top changes; earlier versions stay in the history of the service's public source code.`,

    tmTitle: "Terms of service · CarTrace",
    tmDescription: "CarTrace's conditions of use: the private owners' free logbook, the business registers, what stays and for how long.",
    tmH1: "Terms of service",
    tmSub: `They apply to CarTrace (cartrace.chainintegrate.it). You enter with your ChainIntegrate Account, whose <a href="${ACC_TERMS}" rel="noopener">terms</a> still apply. How we handle data is in the <a href="privacy.html">privacy policy</a>.`,
    tm1t: "1 · Who offers the service",
    tm1: `CarTrace is offered by <b>${ME}</b>, as <b>ChainIntegrate</b> (hereafter "ChainIntegrate"). Contact: info@chainintegrate.it.`,
    tm2t: "2 · What it offers",
    tm2: `<ul>
      <li><b>For private owners</b>: the digital logbook of their cars, <b>free, up to 10 cars</b>, by invitation: the car's details, their own entries (fuel, work, mileage, photos, documents), the services received from businesses, handing the car over to another account, sharing the story.</li>
      <li><b>For businesses</b> (workshops, body shops, tyre shops, dealers, manufacturers, fleets, inspection centres): a business register to sign services, the staff's phones, and for dealers and manufacturers the certified logbook of cars. The register is active until a date and is renewed every year, on the terms agreed with ChainIntegrate.</li>
      <li>The technical cost of every operation is borne by ChainIntegrate, within the limits of section 7.</li>
    </ul>`,
    tm3t: "3 · The free logbook is for personal use",
    tm3: `The free logbook is for following your own or your family's cars. Whoever keeps cars for work (car trade, rental, company fleets) uses a business register. Beyond 10 cars, the service accepts no new cars in the free logbook.`,
    tm4t: "4 · What you write",
    tm4: `<ul>
      <li>What you record must be true: a service signed by a business states work done and the mileage read at that moment. Whoever signs it answers for it.</li>
      <li>In notes and photos, do not put other people's data (names, phones, addresses), nor unlawful content or content you have no rights to.</li>
      <li>Entries and services are neither deleted nor changed: they are corrected with a new version or, for a business, with a signed correction, and the earlier version stays in the story. This is what makes the story reliable.</li>
    </ul>`,
    tm5t: "5 · Cars, handovers and disputes",
    tm5: `<ul>
      <li>A car passes to another account only if its owner offers it and the recipient accepts. Nobody can send you a car without your yes.</li>
      <li>The certified logbook issued by a dealer or a manufacturer prevails over the ones private owners created for the same car, which stay in the story as replaced.</li>
      <li>If two logbooks concern the same car and it is not clear which one is right, ChainIntegrate decides after a check (for example on the registration document). Every decision stays written in the car's story. ChainIntegrate does not read the contents to decide.</li>
    </ul>`,
    tm6t: "6 · Business registers",
    tm6: `<ul>
      <li>The register belongs to the business: ChainIntegrate creates it on request and sets its end date. The business creates its own data key at the first sign-in and keeps its password and recovery code: <b>ChainIntegrate cannot recover them</b>.</li>
      <li>At the end date, unless renewed, the register stops recording new services. Everything already recorded stays: the business keeps reading and exporting it, and the cars' owners keep what they received.</li>
      <li>Handing the register over to another account completes only after 3 days and can be cancelled meanwhile; ChainIntegrate alerts the addresses the business gave.</li>
      <li>The business authorizes and revokes its staff's phones and answers for what they sign.</li>
    </ul>`,
    tm7t: "7 · Fair use and limits",
    tm7: `The service has daily usage limits, per account, per register and overall. ChainIntegrate may refuse or suspend the operations of an account or a register in case of abuse, use against the law or these terms, or a security risk, with notice when possible. What is already recorded stays.`,
    tm8t: "8 · Retention and end of the service",
    tm8: `The encrypted files are kept as long as the service exists, even if a business closes or does not renew. The service is at an early stage and offered as it is, with no guarantee of continuous availability. Should it close, ChainIntegrate will announce it at least 60 days in advance, except for causes beyond its control, so that everyone can export their data. What is written to the public archive stays afterwards too.`,
    tm9t: "9 · Liability",
    tm9: `ChainIntegrate does not check the work or the mileage declared: it guarantees that what was recorded, by whom and when, cannot be changed afterwards. Within the limits allowed by law, and except for wilful misconduct or gross negligence, ChainIntegrate is not liable for damage due to: contents recorded by others, loss of keys, passwords or the recovery code, operations confirmed by you or your staff, interruptions of third parties' networks and services.`,
    tm10t: "10 · Changes and governing law",
    tm10: `If these terms change, the date at the top changes; if you do not accept the changes you can stop using the service, and what you recorded stays. Earlier versions stay in the history of the service's public source code. These terms are governed by Italian law; for any dispute the court provided by law has jurisdiction.`,
  },
};
