// The words of CarTrace's guide for private owners (guida.html), in Italian and English. It follows the owners' space
// (/app/) as it is: when a step changes there (site/app), this guide changes with it. Like every client page it never
// names the technology underneath (scripts/build-site.js refuses one that does).

module.exports = {
  it: {
    gdTitle: "Guida · CarTrace",
    gdDescription: "Come si usa CarTrace: l'account, la chiave del libretto, le auto, le voci con le foto, le scadenze, le correzioni, le statistiche, la vendita, il telefono.",
    gdH1: "Guida al libretto",
    gdSub: "Tutto quello che serve per usare CarTrace da privato, passo per passo. Le parole tra virgolette sono quelle che trovi sui pulsanti.",
    gdToc: "In questa guida",
    gdOpen: "Apri il tuo libretto",

    gd1t: "1 · Prima di iniziare: l'account",
    gd1: `<p>Per entrare in CarTrace usi il <strong>ChainIntegrate Account</strong>, su invito. Si crea dal computer, su <a href="https://account.chainintegrate.it/" rel="noopener">account.chainintegrate.it</a>, con l'estensione per il browser: bastano il codice di invito e un minuto.</p>
      <p>Poi puoi aggiungere altri dispositivi all'account:</p>
      <ul>
        <li><strong>Un altro computer</strong>, con l'estensione.</li>
        <li><strong>Il telefono</strong>, con l'app ChainIntegrate Account per Android: la colleghi inquadrando il QR che l'estensione ti mostra.</li>
      </ul>
      <p>Ogni dispositivo si collega come <strong>accesso</strong> o come <strong>amministratore</strong>. Con un accesso fai quasi tutto: aggiungi auto, voci e foto. Vendere un'auto e riceverla, invece, si confermano solo da un dispositivo amministratore: così chi trova il tuo telefono sbloccato non può cederla.</p>`,

    gd2t: "2 · Entrare e creare la chiave del libretto",
    gd2: `<ol>
        <li>Apri <a href="/app/">cartrace.chainintegrate.it/app/</a> (dal telefono: l'icona di CarTrace nell'app) e premi "Entra con ChainIntegrate Account". Confermi l'accesso nella finestra dell'account. L'accesso dura 7 giorni.</li>
        <li>La prima volta crei la <strong>chiave del libretto</strong>: apre i dati delle tue auto da ogni tuo dispositivo. Scegli una password di almeno 10 caratteri che non usi altrove. ChainIntegrate non la conosce e non può recuperarla.</li>
        <li>CarTrace ti mostra il <strong>codice di recupero</strong>: 24 parole. Scrivile su carta e conservale in un posto sicuro; non fotografarle e non salvarle sul computer. Per controllo ti chiede di riscriverne tre.</li>
      </ol>
      <p>Le volte successive basta la password. Se lasci la spunta su "Tieni aperto il libretto su questo dispositivo per 12 ore", per 12 ore non te la chiede, e se il telefono chiude la pagina ritrovi quello che stavi scrivendo. Su un dispositivo che usano anche altri togli la spunta; "Esci", in fondo a "Le mie auto", chiude subito il libretto.</p>`,

    gd3t: "3 · Aggiungere un'auto",
    gd3: `<p>Da "Le mie auto" premi "Aggiungi un'auto" e compila:</p>
      <ul>
        <li><strong>Numero di telaio</strong> (17 caratteri, sul libretto di circolazione alla voce E). Non viene mai pubblicato: l'auto è riconosciuta da un codice anonimo che ne deriva. Se il controllo del telaio non torna, CarTrace te lo segnala.</li>
        <li><strong>Marca, modello</strong> e, se vuoi, l'allestimento.</li>
        <li><strong>Data di immatricolazione</strong> (voce B del libretto di circolazione): da qui partono la storia dell'auto, i chilometri all'anno e la scadenza della revisione.</li>
        <li><strong>Targa</strong> e <strong>chilometri di oggi</strong>, quelli che leggi sul contachilometri: sono la prima voce del libretto.</li>
        <li><strong>Com'è arrivata a te</strong>: <em>nuova</em>, se l'hai avuta dall'immatricolazione (i chilometri partono da 0), oppure <em>usata</em>, con la data di acquisto e i chilometri di allora (dal contratto o dal passaggio di proprietà). Da lì partono i chilometri percorsi da quando è tua, il costo al chilometro e i km all'anno.</li>
      </ul>
      <p>Premi "Continua": prima di scrivere qualcosa CarTrace ti mostra il riepilogo. Controllalo bene e premi "Conferma e sigilla". Se l'auto è già nel tuo libretto, o è già stata consegnata certificata da un'azienda, il riepilogo te lo dice.</p>
      <p>Il libretto gratuito tiene fino a <strong>10 auto</strong>.</p>`,

    gd4t: "4 · Le voci, le scadenze e le correzioni",
    gd4: `<p>Premi "Nuova voce" sotto l'auto, in "Le mie auto", oppure nella pagina dell'auto, dove il pulsante resta sempre in fondo allo schermo. Scegli il tipo (rifornimento, manutenzione, riparazione, gomme, revisione, assicurazione, bollo, solo chilometri, nota): il modulo ti chiede solo quello che serve a quel tipo.</p>
      <ul>
        <li><strong>Rifornimento</strong>: se hai riempito il serbatoio spunta "Ho fatto il pieno": il consumo si calcola da un pieno all'altro.</li>
        <li><strong>Manutenzione</strong>: puoi scrivere quando fare il prossimo tagliando, per data, per chilometri o tutti e due.</li>
        <li><strong>Assicurazione</strong>: compagnia, inizio, scadenza e spesa; se vuoi, numero di polizza, garanzie e foto. <strong>Se vendi l'auto questi dati non passano mai a chi la compra</strong>, nemmeno se passi le altre voci.</li>
        <li><strong>Bollo</strong>: fino a quando è pagato, e quanto.</li>
      </ul>
      <p><strong>Le scadenze.</strong> Nella pagina dell'auto il riquadro "Scadenze" riunisce assicurazione, bollo, revisione e tagliando. Da 30 giorni prima si apre da solo e l'avviso compare anche in "Le mie auto"; per il tagliando a chilometri, da 1.000 km prima. Quando hai rinnovato o pagato, premi il pulsante della scadenza e scrivi la voce nuova. "Aggiungi al calendario" scarica un file da aprire: aggiunge la data al tuo calendario, con avvisi 30 e 7 giorni prima. CarTrace non ti manda messaggi: per essere avvisato senza aprirlo usa il calendario. Valgono sempre la tua polizza e il libretto di circolazione.</p>
      <p>Puoi aggiungere fino a <strong>3 foto</strong> (per ora solo immagini, non PDF): lo scontrino, la fattura, il contachilometri. Prima di partire dal telefono vengono ricodificate (perdono posizione, modello del telefono e altri dati nascosti) e cifrate: le vedi tu, e chi riceverà l'auto se gliele passi.</p>
      <p>"Continua" ti mostra il riepilogo; "Conferma e sigilla" la scrive. I chilometri vengono <strong>sigillati</strong>: chi comprerà l'auto potrà verificare che non sono stati abbassati.</p>
      <p><strong>Le voci non si cancellano, si correggono.</strong> Premi "Correggi" in fondo alla voce, scegli il motivo e scrivi i valori giusti. Il valore originale resta visibile accanto a quello corretto, con il motivo; statistiche, chilometri e scadenze usano solo quello corretto. Se la voce è doppia o era di un'altra auto, scegli quel motivo: resta visibile ma non conta più. Puoi correggere le voci tue e quelle che hai confermato, non quelle di un proprietario precedente; dopo la vendita non correggi più.</p>
      <p>CarTrace segnala da solo una voce se ha chilometri più bassi della voce precedente o una data anteriore all'immatricolazione. Le voci segnalate non contano nelle statistiche.</p>
      <p>Le voci si mettono in ordine di data: puoi aggiungere anche un rifornimento o un tagliando di mesi fa.</p>`,

    gd5t: "5 · Correggere la scheda dell'auto",
    gd5: `<p>Se nella scheda manca qualcosa (la data di immatricolazione, la targa nuova, se l'hai avuta nuova o usata) apri l'auto, premi "Gestisci" in alto e "Correggi la scheda". Scrivi i dati giusti, scegli il motivo (un errore, un dato cambiato, un dato che mancava) e premi "Controlla le modifiche". Il riepilogo mostra solo ciò che cambia, prima → dopo. Alla conferma viene sigillata una nuova versione; nella storia restano il valore di prima, quello nuovo e il motivo.</p>`,

    gd6t: "6 · Le statistiche",
    gd6: `<p>Nella pagina dell'auto, sotto la storia, trovi i conti principali, calcolati sul tuo dispositivo dalle tue voci. "Tutte le statistiche e i grafici" apre gli altri:</p>
      <ul>
        <li>chilometri percorsi e chilometri all'anno dall'immatricolazione;</li>
        <li>spesa totale, costo al chilometro, prezzo medio al litro e consumo medio;</li>
        <li>il grafico dei chilometri nel tempo.</li>
      </ul>
      <p>Più sotto, <strong>"Nel periodo"</strong> fa i conti di un periodo a tua scelta: gli ultimi 12 mesi, un anno, oppure "Date a scelta" con il giorno di inizio e di fine. Per quel periodo vedi la spesa, i chilometri percorsi, il costo al chilometro, quante voci hai registrato, il grafico della spesa (per mese, o per anno se il periodo supera i due anni) e il <strong>riepilogo per tipo</strong>: per ogni tipo di voce quante sono, quanto hai speso, che parte della spesa è e la data dell'ultima. Con "Tipo" guardi un tipo solo, per esempio quanto hai speso di carburante quest'anno.</p>
      <p>Il consumo si calcola da un pieno all'altro; il costo al chilometro conta i chilometri dalla prima spesa che hai registrato.</p>
      <p><strong>La storia in un file.</strong> Con "Gestisci" e poi "Scarica la storia" crei un PDF: "Completa", con spese, note, foto e assicurazione, oppure "Senza spese e note", da mostrare a chi vuole comprare l'auto. Il file nasce sul tuo dispositivo e non passa da noi. Non è cifrato: chi lo riceve lo legge, telaio e targa compresi.</p>`,

    gd7t: "7 · Vendere o cedere un'auto",
    gd7: `<ol>
        <li>Chi riceve l'auto deve avere un ChainIntegrate Account ed essere entrato in CarTrace almeno una volta, creando la chiave del libretto. In "Le mie auto" vede il nome con cui lo trovi, per esempio <strong>@Mario#e7f1</strong>.</li>
        <li>Da un dispositivo <strong>amministratore</strong>, apri l'auto, premi "Gestisci" in alto e poi "Vendi o cedi". Cerca il nome e scegli il profilo giusto: le quattro lettere dopo il # distinguono due persone con lo stesso nome.</li>
        <li>Scegli se passare anche le tue voci. Se sì, chi riceve legge tutta la storia con le foto; se no, vede solo quante sono e chi le ha scritte. L'assicurazione non passa in nessun caso.</li>
        <li>"Controlla l'offerta", poi "Conferma e offri". L'auto resta tua finché l'altro non accetta; fino ad allora puoi premere "Annulla l'offerta". Attenzione: chi riceve l'offerta legge subito la scheda (e le voci, se le passi), anche se poi annulli.</li>
        <li>Chi riceve, anche lui da un dispositivo amministratore, trova l'auto in "Auto offerte a te", ne legge la scheda, indica la data del passaggio e i chilometri alla consegna (già proposti dall'ultima lettura sigillata) e preme "Ricevi l'auto". Per chi la riceve è un'auto usata da quel momento: i suoi chilometri e il suo costo al chilometro partono da lì.</li>
      </ol>
      <p>Nessuno può mandarti un'auto senza il tuo sì. Se tieni aperta la pagina mentre l'altro account conferma, si aggiorna da sola in circa mezzo minuto; per non aspettare premi la freccia ↻ in alto.</p>
      <p><strong>Cambi solo account?</strong> Se l'auto resta tua, usa "Sposta su un altro mio account": passano scheda, voci, assicurazione e foto, e la data e i chilometri di acquisto e le statistiche non cambiano. Prima entra in CarTrace una volta con il nuovo account e crea la chiave del libretto; poi sposta l'auto da quello vecchio e conferma da quello nuovo, tutti e due da un dispositivo amministratore. Nella storia compare "Cambio di account".</p>`,

    gd8t: "8 · Far usare l'auto a un'altra persona",
    gd8: `<p>L'auto è tua ma la usa anche qualcun altro? Può aggiungere rifornimenti, spese e foto <strong>con il suo account</strong>. Il tuo account è personale: non darlo a nessuno.</p>
      <ol>
        <li>L'altra persona deve avere il suo ChainIntegrate Account ed essere entrata in CarTrace almeno una volta, creando la chiave del suo libretto.</li>
        <li>Apri l'auto, premi "Gestisci" in alto, poi "Fai usare quest'auto", e cerca il nome della persona.</li>
        <li>Scegli cosa vede. <strong>"Vede tutta la storia"</strong>: scheda completa, voci, spese, foto, assicurazione e statistiche; ti chiediamo una conferma nella finestra dell'account. <strong>"Vede solo le sue voci"</strong>: marca, modello, targa, ultimi chilometri e date delle scadenze, più quello che scrive lei; nessuna conferma.</li>
        <li>L'altra persona trova l'invito in "Le mie auto" e lo accetta. Da quel momento l'auto compare tra le "Auto che usi", separata dalle sue.</li>
      </ol>
      <p><strong>Le voci le confermi tu.</strong> Quello che scrive arriva nella pagina dell'auto, sotto "Da confermare". Con "Controlla e conferma" entra nella storia, con scritto chi l'ha aggiunta; con "Rifiuta" non entra e le foto vengono cancellate. Ogni voce chiede una conferma. Finché è in attesa, chi l'ha scritta può ritirarla.</p>
      <p><strong>Puoi cambiare idea.</strong> Sotto "Chi usa quest'auto" cambi cosa vede la persona o la togli. Se vedeva tutta la storia, ti chiediamo una conferma: serve a chiudere le voci nuove. Se non la completi, la pagina te lo ricorda. Quello che ha già potuto leggere resta leggibile per lei.</p>
      <p>Chi usa l'auto non può venderla, correggere la scheda o le voci già nella storia né invitare altri, e può smettere quando vuole con "Non uso più quest'auto". Al massimo 4 persone per auto. Se vendi l'auto o la sposti su un altro tuo account, i permessi finiscono e le voci ancora da confermare vanno perse: confermale prima.</p>`,

    gd9t: "9 · Dal telefono",
    gd9: `<p>Nell'app ChainIntegrate Account, l'icona di CarTrace apre il tuo libretto. Funziona come dal computer; ogni operazione la confermi nella finestra dell'app, con impronta, volto o PIN.</p>
      <ul>
        <li>Per le foto, "Scegli file" ti lascia usare la fotocamera o la galleria.</li>
        <li>Se lasci l'app in sospeso, Android può chiudere la pagina: con il libretto tenuto aperto la ritrovi com'era, con quello che stavi scrivendo.</li>
        <li>Per vendere o ricevere un'auto dal telefono, il telefono deve essere collegato come amministratore; altrimenti usa il computer.</li>
      </ul>`,

    gd10t: "10 · Se perdi la password o il telefono",
    gd10: `<ul>
        <li><strong>Password dimenticata</strong>: nella schermata "Apri il tuo libretto" premi "Ho perso la password", scrivi le 24 parole del codice di recupero e scegli una nuova password. Vale da subito su tutti i tuoi dispositivi.</li>
        <li><strong>Telefono o computer persi</strong>: dall'account togli il dispositivo perso. Le tue auto e la tua storia non stanno sul dispositivo: su quello nuovo entri e apri il libretto con la password.</li>
        <li><strong>Password e codice di recupero persi entrambi</strong>: le auto restano tue, e la loro storia pubblica resta, ma i contenuti cifrati (voci, foto, targa) non si possono più aprire. Nessuno, nemmeno ChainIntegrate, può recuperarli. Per questo il codice va scritto su carta.</li>
      </ul>`,

    gd11t: "11 · Domande e aiuto",
    gd11: `<p>Per un dubbio, un errore o un'idea scrivi a <a href="mailto:info@chainintegrate.it">info@chainintegrate.it</a>. Se qualcosa non funziona, indica il messaggio che vedi sullo schermo.</p>
      <p>Come trattiamo i tuoi dati lo trovi nell'<a href="/privacy.html">informativa privacy</a>; le regole del servizio nei <a href="/termini.html">termini</a>.</p>`,
  },

  en: {
    gdTitle: "Guide · CarTrace",
    gdDescription: "How to use CarTrace: the account, the logbook's key, the cars, entries with photos, deadlines, corrections, statistics, selling, the phone.",
    gdH1: "The logbook guide",
    gdSub: "Everything you need to use CarTrace as a private owner, step by step. Words in quotes are the ones on the buttons.",
    gdToc: "In this guide",
    gdOpen: "Open your logbook",

    gd1t: "1 · Before you start: the account",
    gd1: `<p>You sign in to CarTrace with the <strong>ChainIntegrate Account</strong>, by invitation. You create it from a computer, on <a href="https://account.chainintegrate.it/" rel="noopener">account.chainintegrate.it</a>, with the browser extension: an invitation code and a minute are enough.</p>
      <p>Then you can add more devices to the account:</p>
      <ul>
        <li><strong>Another computer</strong>, with the extension.</li>
        <li><strong>Your phone</strong>, with the ChainIntegrate Account app for Android: you link it by scanning the QR code the extension shows you.</li>
      </ul>
      <p>Each device is linked as an <strong>access</strong> or as an <strong>administrator</strong>. With an access you do almost everything: add cars, entries and photos. Selling a car and receiving one, though, are confirmed only from an administrator device: so whoever finds your phone unlocked cannot hand your car over.</p>`,

    gd2t: "2 · Signing in and creating the logbook's key",
    gd2: `<ol>
        <li>Open <a href="/app/">cartrace.chainintegrate.it/app/</a> (on the phone: CarTrace's icon in the app) and press "Sign in with ChainIntegrate Account". Confirm the sign-in in the account's window. It lasts 7 days.</li>
        <li>The first time you create the <strong>logbook's key</strong>: it opens your cars' data from each of your devices. Choose a password of at least 10 characters that you use nowhere else. ChainIntegrate does not know it and cannot recover it.</li>
        <li>CarTrace shows you the <strong>recovery code</strong>: 24 words. Write them on paper and keep them somewhere safe; do not photograph them or save them on the computer. To check, it asks you to type three of them.</li>
      </ol>
      <p>From then on the password is enough. If you leave "Keep the logbook open on this device for 12 hours" ticked, it is not asked for 12 hours, and if the phone closes the page you find what you were typing. On a device others use too, untick it; "Sign out", at the end of "My cars", closes the logbook at once.</p>`,

    gd3t: "3 · Adding a car",
    gd3: `<p>From "My cars" press "Add a car" and fill in:</p>
      <ul>
        <li>The <strong>VIN</strong> (17 characters, on the registration document under E). It is never published: the car is known by an anonymous code derived from it. If the VIN's check does not add up, CarTrace tells you.</li>
        <li><strong>Make, model</strong> and, if you like, the trim.</li>
        <li>The <strong>registration date</strong> (B on the registration document): the car's story, the km per year and the inspection's due date start from it.</li>
        <li>The <strong>plate</strong> and <strong>today's mileage</strong>, what the odometer reads: it is the logbook's first entry.</li>
        <li><strong>How it came to you</strong>: <em>new</em>, if you have had it since its registration (the mileage starts from 0), or <em>used</em>, with the date of purchase and the mileage then (from the sale agreement or the change of ownership). The km driven since it is yours, the cost per km and the km per year start there.</li>
      </ul>
      <p>Press "Continue": before anything is written CarTrace shows you a summary. Check it carefully and press "Confirm and seal". If the car is already in your logbook, or was already delivered certified by a business, the summary tells you.</p>
      <p>The free logbook holds up to <strong>10 cars</strong>.</p>`,

    gd4t: "4 · Entries, deadlines and corrections",
    gd4: `<p>Press "New entry" under the car, in "My cars", or on the car's page, where the button always stays at the bottom of the screen. Choose the kind (fuel, maintenance, repair, tyres, inspection, insurance, road tax, mileage only, note): the form asks only what that kind needs.</p>
      <ul>
        <li><strong>Fuel</strong>: if you filled up, tick "I filled the tank": consumption is worked out from one full tank to the next.</li>
        <li><strong>Maintenance</strong>: you can write when the next service is due, by date, by mileage or both.</li>
        <li><strong>Insurance</strong>: company, start, expiry and cost; if you like, the policy number, the covers and photos. <strong>If you sell the car these details never pass to whoever buys it</strong>, not even if you hand over the other entries.</li>
        <li><strong>Road tax</strong>: until when it is paid, and how much.</li>
      </ul>
      <p><strong>Deadlines.</strong> On the car's page the "Deadlines" box gathers insurance, road tax, inspection and service. From 30 days before it opens by itself and the warning also shows in "My cars"; for a service by mileage, from 1,000 km before. Once you have renewed or paid, press the deadline's button and write the new entry. "Add to calendar" downloads a file to open: it adds the date to your calendar, with reminders 30 and 7 days before. CarTrace sends you no messages: to be warned without opening it, use the calendar. Your policy and the registration document are always what counts.</p>
      <p>You can add up to <strong>3 photos</strong> (pictures only for now, no PDF): the receipt, the invoice, the odometer. Before they leave the phone they are re-encoded (losing location, phone model and other hidden data) and encrypted: you see them, and so does whoever receives the car if you hand them over.</p>
      <p>"Continue" shows you the summary; "Confirm and seal" writes it. The mileage is <strong>sealed</strong>: whoever buys the car can check it was never lowered.</p>
      <p><strong>Entries are not deleted, they are corrected.</strong> Press "Correct" at the bottom of the entry, choose the reason and write the right values. The original value stays visible beside the corrected one, with the reason; statistics, mileage and deadlines use the corrected one only. If the entry was made twice or belonged to another car, choose that reason: it stays visible but no longer counts. You can correct your own entries and those you confirmed, not an earlier owner's; after a sale you correct nothing more.</p>
      <p>CarTrace flags an entry by itself if its mileage is lower than the entry before or its date is before the registration. Flagged entries do not count in the statistics.</p>
      <p>Entries are sorted by date: you can add a refuelling or a service from months ago too.</p>`,

    gd5t: "5 · Correcting the car's details",
    gd5: `<p>If something is missing in the details (the registration date, a new plate, whether you had it new or used) open the car, press "Manage" at the top and "Correct the details". Write the right details, choose the reason (a mistake, something that changed, something missing) and press "Check the changes". The summary shows only what changes, before → after. On confirming, a new version is sealed; the story keeps the earlier value, the new one and the reason.</p>`,

    gd6t: "6 · Statistics",
    gd6: `<p>On the car's page, under the story, you find the main figures, worked out on your device from your entries. "All statistics and charts" opens the others:</p>
      <ul>
        <li>km driven and km per year since the registration;</li>
        <li>total spent, cost per km, average price per litre and average consumption;</li>
        <li>the chart of the mileage over time.</li>
      </ul>
      <p>Further down, <strong>"In the period"</strong> works out a period of your choice: the last 12 months, a year, or "Dates of your choice" with a first and a last day. For that period you see the spending, the km driven, the cost per km, how many entries you recorded, the spending chart (per month, or per year when the period spans more than two years) and the <strong>summary by kind</strong>: for each kind of entry how many there are, how much you spent, its share of the spending and the latest date. With "Kind" you look at one kind alone, for example how much fuel cost you this year.</p>
      <p>Consumption is worked out from one full tank to the next; the cost per km counts the km from the first expense you recorded.</p>
      <p><strong>The story in a file.</strong> With "Manage" and then "Download the story" you make a PDF: "Complete", with costs, notes, photos and insurance, or "Without costs and notes", to show to a possible buyer. The file is made on your device and does not pass through us. It is not encrypted: whoever gets it reads it, VIN and plate included.</p>`,

    gd7t: "7 · Selling or handing over a car",
    gd7: `<ol>
        <li>Whoever receives the car needs a ChainIntegrate Account and must have signed in to CarTrace at least once, creating the logbook's key. In "My cars" they see the name you find them by, for example <strong>@Mario#e7f1</strong>.</li>
        <li>From an <strong>administrator</strong> device, open the car, press "Manage" at the top and then "Sell or hand over". Search the name and pick the right profile: the four characters after the # tell apart two people with the same name.</li>
        <li>Choose whether to hand over your entries too. If yes, the receiver reads the whole story with its photos; if not, they see only how many there are and who wrote them. The insurance is not handed over in either case.</li>
        <li>"Check the offer", then "Confirm and offer". The car stays yours until the other accepts; until then you can press "Cancel the offer". Mind: the receiver reads the details (and the entries, if you hand them over) at once, even if you cancel later.</li>
        <li>The receiver, also from an administrator device, finds the car under "Cars offered to you", reads its details, gives the date of the handover and the mileage then (already filled from the latest sealed reading) and presses "Receive the car". For the receiver it is a used car from then on: their own mileage and cost per km start there.</li>
      </ol>
      <p>Nobody can send you a car without your yes. If you keep the page open while the other account confirms, it updates by itself in about half a minute; to skip the wait press the ↻ arrow at the top.</p>
      <p><strong>Only changing account?</strong> If the car stays yours, use "Move to another account of mine": details, entries, insurance and photos all move, and the purchase's date and mileage and the statistics stay as they are. First sign in to CarTrace once with the new account and create the logbook's key; then move the car from the old one and confirm from the new one, both from an administrator device. The story shows "Change of account".</p>`,

    gd8t: "8 · Letting another person use the car",
    gd8: `<p>The car is yours but someone else drives it too? They can add refuellings, expenses and photos <strong>with their own account</strong>. Your account is personal: do not give it to anyone.</p>
      <ol>
        <li>The other person needs their own ChainIntegrate Account and to have signed in to CarTrace at least once, creating their logbook's key.</li>
        <li>Open the car, press "Manage" at the top, then "Let someone use this car", and look for the person's name.</li>
        <li>Choose what they see. <strong>"The whole story"</strong>: all the details, entries, expenses, photos, insurance and statistics; we ask for one confirmation in the account's window. <strong>"Only their own entries"</strong>: make, model, plate, latest mileage and the deadlines' dates, plus what they write; no confirmation.</li>
        <li>The other person finds the invitation in "My cars" and accepts it. From then on the car is among the "Cars you use", apart from their own.</li>
      </ol>
      <p><strong>You confirm the entries.</strong> What they write reaches the car's page, under "To confirm". With "Check and confirm" it joins the story, saying who added it; with "Refuse" it does not, and its photos are deleted. Each entry asks for one confirmation. While it waits, whoever wrote it can withdraw it.</p>
      <p><strong>You can change your mind.</strong> Under "Who uses this car" you change what the person sees or remove them. If they saw the whole story, we ask for one confirmation: it closes the new entries to them. If you do not complete it, the page reminds you. What they could already read stays readable for them.</p>
      <p>Whoever uses the car cannot sell it, correct its details or the story's entries, or invite others, and can stop at any time with "I no longer use this car". At most 4 people per car. If you sell the car or move it to another account of yours, the permissions end and the entries still to confirm are lost: confirm them first.</p>`,

    gd9t: "9 · On the phone",
    gd9: `<p>In the ChainIntegrate Account app, CarTrace's icon opens your logbook. It works as on the computer; you confirm each operation in the app's window, with fingerprint, face or PIN.</p>
      <ul>
        <li>For photos, "Choose file" lets you use the camera or the gallery.</li>
        <li>If you leave the app in the background, Android may close the page: with the logbook kept open you find it as it was, with what you were typing.</li>
        <li>To sell or receive a car from the phone, the phone must be linked as an administrator; otherwise use the computer.</li>
      </ul>`,

    gd10t: "10 · If you lose the password or the phone",
    gd10: `<ul>
        <li><strong>Forgotten password</strong>: on the "Open your logbook" screen press "I lost the password", type the 24 words of the recovery code and choose a new password. It holds at once on all your devices.</li>
        <li><strong>Lost phone or computer</strong>: remove the lost device from the account. Your cars and their story are not on the device: on the new one you sign in and open the logbook with the password.</li>
        <li><strong>Both password and recovery code lost</strong>: the cars stay yours, and their public story stays, but the encrypted contents (entries, photos, plate) can no longer be opened. Nobody, not even ChainIntegrate, can recover them. This is why the code goes on paper.</li>
      </ul>`,

    gd11t: "11 · Questions and help",
    gd11: `<p>For a doubt, a mistake or an idea write to <a href="mailto:info@chainintegrate.it">info@chainintegrate.it</a>. If something does not work, tell us the message you see on the screen.</p>
      <p>How we handle your data is in the <a href="/en/privacy.html">privacy notice</a>; the service's rules in the <a href="/en/termini.html">terms</a>.</p>`,
  },
};
