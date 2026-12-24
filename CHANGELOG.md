# Co je nového

Seznam změn pro tým, nejnovější nahoře. Každé vydání má číslo a v hlavní větvi jeden commit se stejným číslem na začátku, takže se dá vrátit. Postup popisuje [docs/RELEASES.md](docs/RELEASES.md).

## 0.23.0 – 24. 12. 2026

V nabídce může být práce a doprava, DPH 12 % a počítat umí i firma, která není plátce.

### Nové

- **Práce a doprava v ceníku.** Ve Skladu je nová část „Práce, doprava a služby“. Zadáte třeba montáž za hodinu nebo dopravu za kilometr a v kalkulaci je vyberete stejně jako zboží. Na sklad ani do nákupu se nepočítají a řidič je nemá v seznamu k naložení.
- **Doprava podle vašeho ceníku.** Kilometry spočítané přes Mapy.com se vloží do kalkulace s vaší cenou za kilometr. Stejnou cenu ukáže i trasa v Rozvozech.
- **DPH 12 %.** Sazbu 21 nebo 12 % vyberete pod položkami kalkulace. Platí pro celou nabídku a schválením se zamkne. Jestli na sníženou sazbu máte nárok, si ověřte u účetní.
- **Neplátci DPH.** V Nastavení → Údaje firmy vypnete „Jsme plátci DPH“. Nabídky pak mají jednu konečnou cenu a poznámku, že nejste plátce. Schválené nabídky se nezmění.

### Opravy

- **Cena trasy ve vlastní firmě.** Rozvozy počítaly s ukázkovou sazbou 20 Kč za kilometr. Teď berou vaši cenu, a když v ceníku není, řeknou, kde ji doplnit.

**Mění databázi a čeká na zálohu.** Datum nahoře platí až po vydání. Nejdřív je potřeba záloha, potom nainstalovat `supabase/migrations/20261224224500_work_and_vat_rates.sql` a až nakonec vydat aplikaci. Postup je v [docs/RELEASES.md](docs/RELEASES.md). Změna jen rozšiřuje, co databáze přijme, žádný uložený záznam nemění. Aplikace se dá vrátit na 0.22.1, databáze může zůstat.

## 0.22.1 – 24. 12. 2026

Oprava textu a příprava na příští vydání.

### Opravy

- **Nové zboží ve Skladu.** Formulář tvrdil, že nová položka nejde vložit do kalkulace nabídky. Vložit jde, text už to říká.
- **Firma, která prodává jen práci.** Aplikace umí načíst ceník bez jediného zboží. Zapisovat ho začne až příští vydání s prací v ceníku.

Databáze se nemění, dá se vrátit na 0.22.0.

## 0.22.0 – 24. 12. 2026

Nabídka může mít vaše logo a slevu.

### Nové

- **Logo na nabídce.** V Nastavení → Údaje firmy nahrajete PNG, JPG nebo SVG. Vytiskne se nahoře na každé další nabídce. Nabídky, které už odešly, zůstanou, jak byly.
- **Sleva.** Pod položkami kalkulace zadáte slevu v procentech nebo v korunách bez DPH. Hned vidíte, kolik dělá a jaká zůstane marže. Na nabídce je cena před slevou, sleva a cena po slevě.

Sleva se schválením zamkne stejně jako ceny a nová revize ji převezme. Počítá se do Přehledu i do fakturace. Databáze se nemění. Při návratu na 0.21.0 by se sleva přestala počítat, uložená by zůstala. Tahle verze už umí přečíst i to, co bude zapisovat příští vydání (práce v ceníku, DPH 12 %), aby se z něj dalo vrátit.

## 0.21.0 – 24. 12. 2026

Na Přehledu je nový pohled Týden: termíny zakázek a rozvozy vedle sebe.

### Nové

- **Týden.** Přepínač nahoře na Přehledu má vedle „Dnes“ i „Týden“. Každý den ukáže trasy s řidičem a počtem zastávek a zakázky, které se mají ten den dodat. Klepnutím na trasu otevřete její den v Rozvozech.
- **Co nesedí, je vidět.** U termínu je hned napsané, jestli má zakázka rozvoz, jestli jede až po termínu, nebo jestli už je doručená.
- **Končící nabídky.** V den, kdy vyprší platnost nabídky bez odpovědi, ji uvidíte v kalendáři.
- **Co v kalendáři chybí.** Pod týdnem je seznam rozdělaných zakázek bez termínu i bez rozvozu. V aktuálním týdnu jsou nahoře i zakázky po termínu z dřívějška.

Kalendář jen skládá to, co je u zakázek a v rozvozech. Databáze se nemění, dá se vrátit na 0.20.0.

## 0.20.0 – 24. 12. 2026

Kalkulaci založíte i zákazníkovi, který zavolal, a u každého zákazníka vidíte celou historii.

### Nové

- **Nová poptávka bez e-mailu.** Tlačítko je na Přehledu. Zapíšete, kdo volal nebo přišel a co chce, a rovnou počítáte cenu. Z poznámky umí AI navrhnout položky stejně jako z e-mailu.
- **Nabídka i bez poptávky v e-mailu.** Když doplníte adresu zákazníka, nabídka odejde z vaší schránky. Jeho odpověď se sama připojí ke stejné kalkulaci.
- **Zákazníci.** Nová položka v menu. U každého zákazníka jsou jeho e-maily, nabídky, zakázky, kontakt a součet zakázek. Hledá se podle jména, telefonu, e-mailu i zakázky, bez ohledu na háčky a čárky.
- **Karta zákazníka** se otevře i z e-mailu a ze zakázky. Novou poptávku z ní založíte s vyplněným kontaktem.

### Změněno

- U další zprávy ze stejné konverzace E-maily otevřou rozdělanou kalkulaci. Dřív nabízely založit druhou.
- Prázdná kalkulace na Přehledu neukazuje cenu 0 Kč.

Zákazníci se skládají z toho, co ve firmě už je, nic se nezakládá ručně. Dva lidé stejného jména se nesmíchají. Databáze se nemění, dá se vrátit na 0.19.0 (poptávky založené ručně by se tam ukázaly mezi e-maily jako ukázkové).

## 0.19.0 – 24. 12. 2026

E-mail vyřízený po telefonu zmizí jedním klikem a zákazníkovi, který mlčí, připomenete nabídku.

### Nové

- **Vyřízeno bez odpovědi.** Když věc vyřešíte třeba po telefonu, označíte e-mail na Přehledu nebo v E-mailech jako vyřízený. Zmizí celá konverzace a jde vrátit zpět. Jakmile zákazník znovu napíše, objeví se zase.
- **Připomínka nabídky.** Když se 5 dní nikdo neozve, čeká u nabídky předepsaný e-mail s původním PDF v příloze. Odejde až po vaší kontrole. Když zákazníkovi místo toho zavoláte, jen to zapíšete.
- **Soubory u zakázky z nabídky.** Výkresy, fotky a dodací listy nahrajete přímo na záložce Dokumenty. Dřív se ukládal jen název.
- **Co je nového.** V Nastavení najdete číslo verze a tento seznam změn.

### Změněno

- Připomenutí nabídky se počítá od poslední zprávy mezi vámi a zákazníkem. Dřív se počítalo od odeslání, i když zákazník mezitím odpověděl.
- Filtr „Vyřízené“ v E-mailech ukazuje odpovězené i ručně vyřízené zprávy.

Názvy příloh zapsané dřív zůstaly v dokumentech zakázky. Databáze se nemění, dá se vrátit na 0.18.0.

## 0.18.0 – 24. 12. 2026

AI přečte e-mail od zákazníka a připraví položky do kalkulace.

### Nové

- **Položky z e-mailu přes AI.** V rozpracované kalkulaci stiskněte „Navrhnout položky“. AI projde zprávy zákazníka a nabídne zboží z vašeho skladu s množstvím a důvodem, místo dodání, co ve skladu chybí a na co se doptat. Do kalkulace se dostane jen to, co zaškrtnete. Ceny se berou z vašeho ceníku, AI je nevidí ani nenavrhuje.

### Opraveno

- Odkazy v kalkulaci a v okně pro odeslání nabídky mají barvu aplikace.

Tlačítko se ukáže, jen když je na serveru zapnutá živá AI. Každý návrh se počítá do stávajícího limitu 300 dotazů denně na firmu. Databáze se nemění, dá se vrátit na 0.17.0.

## 0.17.0 – 24. 12. 2026

Přehled odpovídá na otázky, kolik peněz je v práci, co hoří a co vyfakturovat.

### Nové

- **Peníze a termíny nahoře.** Místo čtyř počtů je vidět, za kolik máte rozpracováno, kolik je v nabídkách u zákazníků, co je po termínu a co je k fakturaci. Každá karta otevře svůj seznam.
- **Režim řidiče z Přehledu.** Když dnes jede trasa, řidič ji otevře jedním klepnutím.
- **První kroky nové firmy.** Majitel nové firmy vidí čtyři kroky k první nabídce: údaje firmy, e-mail, zboží, kalkulace. Odškrtávají se samy a jdou skrýt.
- **Seznam zakázek** umí zobrazit rozpracované zakázky a ty, které jsou po termínu nebo mají termín do 2 dnů.

### Změněno

- **Jedna konverzace, jeden řádek.** Když zákazník napíše třikrát, je na Přehledu jednou, s počtem zpráv a číslem kalkulace. Jedna odpověď nebo odeslaná nabídka vyřídí celou konverzaci.
- Počty zásob, zastávek a otevřených případů zůstaly na Přehledu níž.

### Opraveno

- Doprava a rozvozy vlastní firmy se počítaly ze Sivic, dokud si firma nenastavila místo výjezdu. Teď se počítají z adresy firmy.

Databáze se nemění, dá se vrátit na 0.16.0.

## 0.16.0 – 24. 12. 2026

Hotová práce se neztratí bez faktury a samostatná zakázka má svou cenu.

### Nové

- **Hlídání fakturace.** Doručená zakázka zůstane na Přehledu s krokem „Vyfakturovat“, dokud u ní neoznačíte, že je faktura hotová (datum a číslo), nebo že se nefakturuje. Faktury dál vystavujete ve svém účetním programu, tady je jen poznámka.
- **Cena samostatné zakázky.** Zadáte ji při zakládání nebo později v detailu. Počítá se do rozpracovaných peněz na Přehledu i v Průběhu zakázek.
- **Seznam zakázek** má sloupec s cenou, počet zakázek k fakturaci a filtr „K fakturaci“.
- **Asistent** odpoví na otázku, co je potřeba vyfakturovat.

### Změněno

- Částka „Rozpracováno“ na Přehledu počítá jen zakázky, které ještě nejsou doručené.
- Změna termínu u zakázky z nabídky je vidět v její historii.

### Opraveno

- „Vymazat pracovní data“ už nesmaže údaje firmy.

Zakázky dokončené před touto verzí se objeví mezi nevyfakturovanými, stačí je jednou odkliknout. Databáze se nemění, dá se vrátit na 0.15.0.

## 0.15.0 – 24. 12. 2026

Zákazník dostane opravdovou nabídku: PDF s údaji vaší firmy, odeslané z vaší schránky.

### Nové

- **Údaje firmy** v Nastavení: název, adresa, IČO, DIČ, kontakty, platnost nabídky a text pod cenami. Vzor v PDF si stáhnete hned tam.
- **Nabídka v PDF.** Stáhnete ji z kalkulace i z dokumentů zakázky. Nákupní ceny, marže ani interní poznámky v ní nejsou. Neschválená nabídka je označená jako návrh, nabídka z ukázkového e-mailu jako ukázka.
- **Odeslání zákazníkovi.** Po schválení otevřete náhled, zkontrolujete adresáta, text i přiložené PDF a teprve pak odešlete. Jedna schválená verze odejde nejvýš jednou.
- **Předal(a) jsem ji jinak.** Když nabídku předáte osobně nebo jinou cestou, jen to zapíšete.
- **Zákazník na nabídce.** Jméno zákazníka jde před prvním schválením opravit.

### Změněno

- Schválení nabídky jen uzamkne ceny. Dokud nabídka opravdu neodejde, píše se u ní „Nabídka schválena“ a další krok je „Odeslat nabídku“. Připomenutí se počítá od skutečného odeslání.
- Místo HTML souboru s označením demo se stahuje PDF.
- Částky s haléři mají vždy dvě desetinná místa (24 538,80 Kč).

### Opraveno

- V kalkulaci na běžném monitoru je vidět i křížek pro smazání řádku.
- Tlačítka v Nastavení se nelepí na sebe.

Nabídky zatím počítají jen s DPH 21 %. Databáze se nemění, dá se vrátit na 0.14.1. Odesílání potřebuje stejné nastavení serveru jako odpovědi na e-maily a avíza o rozvozu.

## 0.14.1 – 24. 12. 2026

Vlastní firma projde celou cestu od poptávky po doručení. Dřív končila hned u kalkulace.

### Opraveno

- **Kalkulace ve vlastní firmě.** Tlačítko „Vytvořit kalkulaci“ u e-mailu končilo chybou, protože do kalkulace vkládalo dopravu z ukázkového ceníku. Kalkulace ze skutečného e-mailu teď začíná prázdná a přidáváte do ní zboží ze svého skladu.
- **Odpověď v zakázce.** Na záložce Komunikace se skutečný e-mail opravdu odešle z vaší schránky, vždy až po potvrzení. Dřív se jen označil jako odeslaný. E-maily, které se tak označily omylem, se vrátí na Přehled mezi nevyřízené.
- **Texty o ukázce.** Vlastní firma už nevidí „Demo prostředí“, „(demo)“ ani výzvu, ať zadává jen fiktivní data.
- **Vymazání dat firmy.** „Vymazat pracovní data“ selhalo, jakmile měla firma nějaké zboží. Okno teď také jasně říká, že smazaná data nejde vrátit.
- **Čísla zakázek.** Druhá zakázka vlastní firmy dostávala číslo Z-1042 místo Z-2.
- **Nákup.** Stránka Nákup po příjmu zboží tvrdila, že se sklad nezměnil. Teď hlásí, co se opravdu stalo. Formulář nového nákupu nabízí vaše zboží, ne ukázkové prkno.
- **Chybové hlášky.** Odmítnutá změna už nezamkne celou aplikaci do obnovení stránky.

### Nové

- Každé vydání má číslo a tento seznam změn.

Databáze se nemění, dá se vrátit na 0.14.0.

## 0.14.0 – 24. 12. 2026

První číslované vydání. Starší práce je v historii Gitu.

### Nové

- **Přehled** ukazuje nejnaléhavější e-maily, další krok u každé zakázky a dnešní provoz.
- **Varování u dnešní trasy**, když je v ní potřeba něco opravit.
- **Stáří e-mailů a nabídek**: je vidět, jak dlouho kdo čeká.
- **Termín dodání** u zakázky a sloupec Termín v seznamu zakázek.
- **Asistent** vyjmenuje konkrétní dnešní úkoly.
- **Automatické testy** na GitHubu zkontrolují každou změnu.

### Opraveno

- Stejný „Další krok“ na Přehledu i v detailu zakázky.
- V Průběhu zakázek je jméno odesílatele místo celé adresy.
- Název a iniciály firmy v menu sedí už při načítání stránky.
- Po příjmu nákupu v zakázce se hlásí, že se množství přičetlo na sklad.
