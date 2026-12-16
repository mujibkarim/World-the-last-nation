// Internationalisation: English (default), German, Persian (Farsi) and Dari.
// Country names come from the browser's Intl.DisplayNames, so they are localised for free.
const en = {
  mode_nations: 'Nations',
  game_day: 'Day {d} · {h}:00', live: 'LIVE', live_note: 'The world runs on the server and never pauses.', nations: 'Nations', nf_all: 'All', nf_top: 'Top 25', nf_active: 'With players',
  st_open: 'open', st_filled: 'filled', st_cancelled: 'cancelled', st_pending: 'pending', st_accepted: 'accepted', st_declined: 'declined', st_expired: 'expired', st_completed: 'completed',
  brand_tag: 'One Planet. 195 Nations. One Living World.',
  nav_map: 'World Map', nav_nation: 'My Nation', nav_economy: 'Economy', nav_rankings: 'Rankings', nav_messages: 'Messages', nav_profile: 'Profile',
  login: 'Log in', register: 'Create account', logout: 'Log out', username: 'Username', email: 'Email', password: 'Password',
  login_or_email: 'Username or email', have_account: 'Already have an account?', no_account: 'New here?',
  map_2d: '2D Map', map_3d: '3D Globe', color_by: 'Colour by', mode_power: 'Power index', mode_members: 'Citizens', mode_continent: 'Continent', mode_stability: 'Stability',
  search_country: 'Search a country…', capital: 'Capital', continent: 'Continent', population: 'Population', rank: 'Rank', citizens: 'Citizens',
  stability: 'Stability', power_index: 'World Power Index', view_nation: 'Open nation', join_nation: 'Become a citizen', change_nation: 'Move to this nation',
  your_nation: 'Your nation', million: 'M', loading: 'Loading…', map_offline: 'The map data could not be downloaded. You can still pick a country from the list.',
  treasury: 'Treasury', gdp_tick: 'Output per tick', tax_rate: 'Tax rate', indices: 'Development', technology: 'Technology', education: 'Education',
  healthcare: 'Healthcare', infrastructure: 'Infrastructure', stockpile: 'National stockpile', resource: 'Resource', deposits: 'Deposits', facility: 'Facility lvl',
  government: 'Government', president: 'President', minister_economy: 'Minister of Economy', minister_development: 'Minister of Development', citizen: 'Citizen',
  vacant: 'vacant', top_citizens: 'Top contributors', history: 'History', projects: 'Development projects', no_projects: 'No active projects.',
  funded: 'funded', building: 'Under construction', completes_tick: 'ready at tick', contribute: 'Contribute', from_wallet: 'From my wallet', from_treasury: 'From treasury',
  steel: 'Steel', work: 'Work a shift', work_help: 'Work in a sector your nation has deposits of. The nation keeps its tax share.', rest: 'Rest', ready: 'Ready',
  donate: 'Donate to treasury', amount_wcu: 'Amount (WCU)', send: 'Send', gov_panel: 'Government office', set_tax: 'Set tax rate', save: 'Save',
  appoint: 'Appoint', dismiss: 'Dismiss', resign: 'Resign from office', start_project: 'Start a project', quote: 'Cost', effect: 'Effect', build_time: 'Build time', ticks: 'ticks',
  join_first: 'Choose your nation on the World Map to start playing.', market: 'Global Market', offers: 'Direct offers', price: 'Price', qty: 'Quantity', buy: 'Buy', sell: 'Sell',
  ref_price: 'Reference', reserve_bid: 'Reserve buys at', reserve_ask: 'Reserve sells at', reserve_stock: 'Reserve stock', bids: 'Buy orders', asks: 'Sell orders',
  recent_trades: 'Recent trades', place_order: 'Place order', act_as: 'Trade as', act_player: 'Myself', act_country: 'The nation', my_orders: 'My orders', national_orders: 'National orders',
  cancel: 'Cancel', status: 'Status', filled: 'Filled', wallet: 'Wallet', inventory: 'Inventory', available: 'available', locked: 'in escrow', fee_note: 'Fee 1% for buyers. Player sellers pay a quarter of their nation\'s tax rate.',
  new_offer: 'New offer', to_player: 'To player', you_give: 'You give', you_ask: 'You ask for', money: 'WCU (money)', incoming: 'Incoming', outgoing: 'Outgoing', accept: 'Accept', decline: 'Decline',
  rankings_title: 'Global Rankings', world_champion: 'World Champion', strongest_economy: 'Strongest Economy', technology_leader: 'Technology Leader', most_developed: 'Most Developed Nation',
  best_diplomatic_network: 'Best Trade Network', highest_welfare: 'Highest Public Welfare', nation: 'Nation', score: 'Score',
  weights_note: 'Each field is converted to a percentile among all 195 nations, so small nations can lead through specialisation. Weights: Economy 25%, Technology 20%, Development 20%, Welfare 15%, Trade network 10%, Infrastructure 10%.',
  global_chat: 'Global chat', national_chat: 'National chat', notifications: 'Notifications', write_message: 'Write a message…', mark_read: 'Mark all read', nothing_yet: 'Nothing here yet.',
  profile: 'Player profile', display_name: 'Display name', avatar: 'Avatar', language: 'Language', bio: 'About me', stats: 'Statistics', contribution: 'Contribution', trades: 'Trades', shifts: 'Work shifts',
  activity: 'Activity', member_since: 'Member since', tick: 'Tick', next_tick: 'Next tick', players: 'players', online: 'online', saved: 'Saved',
  n_order_fill: 'Your order filled: {qty} {res} at {price}', n_role_assigned: 'You are now {role}', n_trade_offer: 'You received a trade offer', n_trade_accepted: 'Your offer was accepted',
  n_trade_declined: 'Your offer was declined', n_trade_expired: 'Your offer expired and was refunded', n_project_completed: 'Project completed: {kind}',
  res_oil: 'Oil', res_gas: 'Natural gas', res_wheat: 'Wheat', res_rice: 'Rice', res_iron: 'Iron', res_copper: 'Copper', res_gold: 'Gold', res_lithium: 'Lithium', res_steel: 'Steel', res_electronics: 'Electronics',
  cont_AF: 'Africa', cont_AS: 'Asia', cont_EU: 'Europe', cont_NA: 'North America', cont_SA: 'South America', cont_OC: 'Oceania',
  k_education: 'Education', k_healthcare: 'Healthcare', k_infrastructure: 'Infrastructure', k_technology: 'Technology', k_facility: 'Facility: {res}',
  produced: 'Produced {n} {res}. You kept {kept}, the nation received {nation}.', joined: 'Welcome, citizen of {name}!', interim_note: 'Elections arrive in a later milestone. Until then the first citizen serves as interim President.',
  fictional_note: 'All governments, statistics and events in this game are fictional game mechanics.', economy: 'Economy', development: 'Development', welfare: 'Welfare', diplomacy: 'Trade network',
  confirm_move: 'Change your nation? You will lose any government role and must wait before moving again.', err_network: 'Network error — please try again.',
};

const de = {
  ...en,
  mode_nations: 'Nationen',
  game_day: 'Tag {d} · {h}:00', live: 'LIVE', live_note: 'Die Welt läuft auf dem Server und pausiert nie.', nations: 'Nationen', nf_all: 'Alle', nf_top: 'Top 25', nf_active: 'Mit Spielern',
  st_open: 'offen', st_filled: 'ausgeführt', st_cancelled: 'storniert', st_pending: 'ausstehend', st_accepted: 'angenommen', st_declined: 'abgelehnt', st_expired: 'abgelaufen', st_completed: 'fertig',
  brand_tag: 'Ein Planet. 195 Nationen. Eine lebendige Welt.',
  nav_map: 'Weltkarte', nav_nation: 'Meine Nation', nav_economy: 'Wirtschaft', nav_rankings: 'Ranglisten', nav_messages: 'Nachrichten', nav_profile: 'Profil',
  login: 'Anmelden', register: 'Konto erstellen', logout: 'Abmelden', username: 'Benutzername', email: 'E-Mail', password: 'Passwort',
  login_or_email: 'Benutzername oder E-Mail', have_account: 'Schon ein Konto?', no_account: 'Neu hier?',
  map_2d: '2D-Karte', map_3d: '3D-Globus', color_by: 'Färben nach', mode_power: 'Machtindex', mode_members: 'Bürger', mode_continent: 'Kontinent', mode_stability: 'Stabilität',
  search_country: 'Land suchen…', capital: 'Hauptstadt', continent: 'Kontinent', population: 'Bevölkerung', rank: 'Rang', citizens: 'Bürger',
  stability: 'Stabilität', power_index: 'Weltmachtindex', view_nation: 'Nation öffnen', join_nation: 'Bürger werden', change_nation: 'In diese Nation wechseln',
  your_nation: 'Deine Nation', million: 'Mio.', loading: 'Lädt…', map_offline: 'Die Kartendaten konnten nicht geladen werden. Du kannst ein Land aus der Liste wählen.',
  treasury: 'Staatskasse', gdp_tick: 'Leistung pro Tick', tax_rate: 'Steuersatz', indices: 'Entwicklung', technology: 'Technologie', education: 'Bildung',
  healthcare: 'Gesundheit', infrastructure: 'Infrastruktur', stockpile: 'Nationaler Vorrat', resource: 'Rohstoff', deposits: 'Vorkommen', facility: 'Anlagenstufe',
  government: 'Regierung', president: 'Präsident', minister_economy: 'Wirtschaftsminister', minister_development: 'Entwicklungsminister', citizen: 'Bürger',
  vacant: 'unbesetzt', top_citizens: 'Größte Beitragende', history: 'Verlauf', projects: 'Entwicklungsprojekte', no_projects: 'Keine aktiven Projekte.',
  funded: 'finanziert', building: 'Im Bau', completes_tick: 'fertig bei Tick', contribute: 'Beitragen', from_wallet: 'Aus meiner Börse', from_treasury: 'Aus der Staatskasse',
  steel: 'Stahl', work: 'Schicht arbeiten', work_help: 'Arbeite in einem Sektor mit Vorkommen deiner Nation. Die Nation erhält ihren Steueranteil.', rest: 'Pause', ready: 'Bereit',
  donate: 'An die Staatskasse spenden', amount_wcu: 'Betrag (WCU)', send: 'Senden', gov_panel: 'Regierungsbüro', set_tax: 'Steuersatz festlegen', save: 'Speichern',
  appoint: 'Ernennen', dismiss: 'Entlassen', resign: 'Amt niederlegen', start_project: 'Projekt starten', quote: 'Kosten', effect: 'Wirkung', build_time: 'Bauzeit', ticks: 'Ticks',
  join_first: 'Wähle deine Nation auf der Weltkarte, um zu spielen.', market: 'Weltmarkt', offers: 'Direktangebote', price: 'Preis', qty: 'Menge', buy: 'Kaufen', sell: 'Verkaufen',
  ref_price: 'Referenz', reserve_bid: 'Reserve kauft zu', reserve_ask: 'Reserve verkauft zu', reserve_stock: 'Reservebestand', bids: 'Kaufaufträge', asks: 'Verkaufsaufträge',
  recent_trades: 'Letzte Abschlüsse', place_order: 'Auftrag erteilen', act_as: 'Handeln als', act_player: 'Ich selbst', act_country: 'Die Nation', my_orders: 'Meine Aufträge', national_orders: 'Nationale Aufträge',
  cancel: 'Stornieren', status: 'Status', filled: 'Ausgeführt', wallet: 'Börse', inventory: 'Lager', available: 'verfügbar', locked: 'hinterlegt', fee_note: '1 % Gebühr für Käufer. Spieler-Verkäufer zahlen ein Viertel des Steuersatzes ihrer Nation.',
  new_offer: 'Neues Angebot', to_player: 'An Spieler', you_give: 'Du gibst', you_ask: 'Du verlangst', money: 'WCU (Geld)', incoming: 'Eingehend', outgoing: 'Ausgehend', accept: 'Annehmen', decline: 'Ablehnen',
  rankings_title: 'Globale Ranglisten', world_champion: 'Weltmeister', strongest_economy: 'Stärkste Wirtschaft', technology_leader: 'Technologieführer', most_developed: 'Am weitesten entwickelt',
  best_diplomatic_network: 'Bestes Handelsnetz', highest_welfare: 'Höchste Wohlfahrt', nation: 'Nation', score: 'Wert',
  weights_note: 'Jeder Bereich wird in ein Perzentil unter allen 195 Nationen umgerechnet, damit kleine Nationen durch Spezialisierung führen können. Gewichte: Wirtschaft 25 %, Technologie 20 %, Entwicklung 20 %, Wohlfahrt 15 %, Handelsnetz 10 %, Infrastruktur 10 %.',
  global_chat: 'Globaler Chat', national_chat: 'Nationaler Chat', notifications: 'Benachrichtigungen', write_message: 'Nachricht schreiben…', mark_read: 'Alle gelesen', nothing_yet: 'Noch nichts hier.',
  profile: 'Spielerprofil', display_name: 'Anzeigename', avatar: 'Avatar', language: 'Sprache', bio: 'Über mich', stats: 'Statistik', contribution: 'Beitrag', trades: 'Handel', shifts: 'Schichten',
  activity: 'Aktivität', member_since: 'Mitglied seit', tick: 'Tick', next_tick: 'Nächster Tick', players: 'Spieler', online: 'online', saved: 'Gespeichert',
  n_order_fill: 'Auftrag ausgeführt: {qty} {res} zu {price}', n_role_assigned: 'Du bist jetzt {role}', n_trade_offer: 'Du hast ein Handelsangebot erhalten', n_trade_accepted: 'Dein Angebot wurde angenommen',
  n_trade_declined: 'Dein Angebot wurde abgelehnt', n_trade_expired: 'Dein Angebot ist abgelaufen und wurde erstattet', n_project_completed: 'Projekt fertig: {kind}',
  res_oil: 'Öl', res_gas: 'Erdgas', res_wheat: 'Weizen', res_rice: 'Reis', res_iron: 'Eisen', res_copper: 'Kupfer', res_gold: 'Gold', res_lithium: 'Lithium', res_steel: 'Stahl', res_electronics: 'Elektronik',
  cont_AF: 'Afrika', cont_AS: 'Asien', cont_EU: 'Europa', cont_NA: 'Nordamerika', cont_SA: 'Südamerika', cont_OC: 'Ozeanien',
  k_education: 'Bildung', k_healthcare: 'Gesundheit', k_infrastructure: 'Infrastruktur', k_technology: 'Technologie', k_facility: 'Anlage: {res}',
  produced: '{n} {res} produziert. Du behältst {kept}, die Nation erhält {nation}.', joined: 'Willkommen, Bürger von {name}!', interim_note: 'Wahlen kommen in einem späteren Meilenstein. Bis dahin ist der erste Bürger Interimspräsident.',
  fictional_note: 'Alle Regierungen, Statistiken und Ereignisse in diesem Spiel sind fiktive Spielmechaniken.', economy: 'Wirtschaft', development: 'Entwicklung', welfare: 'Wohlfahrt', diplomacy: 'Handelsnetz',
  confirm_move: 'Nation wechseln? Du verlierst jedes Regierungsamt und musst warten, bevor du erneut wechseln kannst.', err_network: 'Netzwerkfehler – bitte erneut versuchen.',
};

const fa = {
  ...en,
  mode_nations: 'کشورها',
  game_day: 'روز {d} · ساعت {h}', live: 'زنده', live_note: 'جهان روی سرور اجرا می‌شود و هرگز متوقف نمی‌شود.', nations: 'کشورها', nf_all: 'همه', nf_top: '۲۵ برتر', nf_active: 'دارای بازیکن',
  st_open: 'باز', st_filled: 'انجام شده', st_cancelled: 'لغو شده', st_pending: 'در انتظار', st_accepted: 'پذیرفته شد', st_declined: 'رد شد', st_expired: 'منقضی', st_completed: 'تکمیل شده',
  brand_tag: 'یک سیاره. ۱۹۵ ملت. یک جهان زنده.',
  nav_map: 'نقشهٔ جهان', nav_nation: 'کشور من', nav_economy: 'اقتصاد', nav_rankings: 'رتبه‌بندی', nav_messages: 'پیام‌ها', nav_profile: 'پروفایل',
  login: 'ورود', register: 'ساخت حساب', logout: 'خروج', username: 'نام کاربری', email: 'ایمیل', password: 'رمز عبور',
  login_or_email: 'نام کاربری یا ایمیل', have_account: 'حساب دارید؟', no_account: 'تازه‌وارد هستید؟',
  map_2d: 'نقشهٔ دوبعدی', map_3d: 'کرهٔ سه‌بعدی', color_by: 'رنگ‌بندی بر اساس', mode_power: 'شاخص قدرت', mode_members: 'شهروندان', mode_continent: 'قاره', mode_stability: 'ثبات',
  search_country: 'جست‌وجوی کشور…', capital: 'پایتخت', continent: 'قاره', population: 'جمعیت', rank: 'رتبه', citizens: 'شهروندان',
  stability: 'ثبات', power_index: 'شاخص قدرت جهانی', view_nation: 'باز کردن کشور', join_nation: 'شهروند شوید', change_nation: 'انتقال به این کشور',
  your_nation: 'کشور شما', million: 'میلیون', loading: 'در حال بارگذاری…', map_offline: 'دادهٔ نقشه دانلود نشد. همچنان می‌توانید کشور را از فهرست انتخاب کنید.',
  treasury: 'خزانه', gdp_tick: 'تولید در هر دور', tax_rate: 'نرخ مالیات', indices: 'توسعه', technology: 'فناوری', education: 'آموزش',
  healthcare: 'بهداشت', infrastructure: 'زیرساخت', stockpile: 'ذخایر ملی', resource: 'منبع', deposits: 'معادن', facility: 'سطح تأسیسات',
  government: 'دولت', president: 'رئیس‌جمهور', minister_economy: 'وزیر اقتصاد', minister_development: 'وزیر توسعه', citizen: 'شهروند',
  vacant: 'خالی', top_citizens: 'بیشترین مشارکت', history: 'تاریخچه', projects: 'پروژه‌های توسعه', no_projects: 'پروژهٔ فعالی نیست.',
  funded: 'تأمین شده', building: 'در حال ساخت', completes_tick: 'آماده در دور', contribute: 'مشارکت', from_wallet: 'از کیف پول من', from_treasury: 'از خزانه',
  steel: 'فولاد', work: 'یک شیفت کار', work_help: 'در بخشی کار کنید که کشورتان معدن آن را دارد. سهم مالیات به کشور می‌رسد.', rest: 'استراحت', ready: 'آماده',
  donate: 'اهدا به خزانه', amount_wcu: 'مبلغ (WCU)', send: 'ارسال', gov_panel: 'دفتر دولت', set_tax: 'تعیین نرخ مالیات', save: 'ذخیره',
  appoint: 'انتصاب', dismiss: 'برکناری', resign: 'استعفا', start_project: 'شروع پروژه', quote: 'هزینه', effect: 'اثر', build_time: 'زمان ساخت', ticks: 'دور',
  join_first: 'برای شروع بازی، کشورتان را روی نقشهٔ جهان انتخاب کنید.', market: 'بازار جهانی', offers: 'پیشنهادهای مستقیم', price: 'قیمت', qty: 'مقدار', buy: 'خرید', sell: 'فروش',
  ref_price: 'قیمت مرجع', reserve_bid: 'ذخیره می‌خرد به', reserve_ask: 'ذخیره می‌فروشد به', reserve_stock: 'موجودی ذخیره', bids: 'سفارش‌های خرید', asks: 'سفارش‌های فروش',
  recent_trades: 'معاملات اخیر', place_order: 'ثبت سفارش', act_as: 'معامله به نام', act_player: 'خودم', act_country: 'کشور', my_orders: 'سفارش‌های من', national_orders: 'سفارش‌های ملی',
  cancel: 'لغو', status: 'وضعیت', filled: 'انجام شده', wallet: 'کیف پول', inventory: 'انبار', available: 'در دسترس', locked: 'در امانت', fee_note: 'کارمزد ۱٪ برای خریدار. فروشندگان بازیکن یک‌چهارم نرخ مالیات کشورشان را می‌پردازند.',
  new_offer: 'پیشنهاد تازه', to_player: 'به بازیکن', you_give: 'شما می‌دهید', you_ask: 'شما می‌خواهید', money: 'WCU (پول)', incoming: 'دریافتی', outgoing: 'ارسالی', accept: 'پذیرفتن', decline: 'رد کردن',
  rankings_title: 'رتبه‌بندی جهانی', world_champion: 'قهرمان جهان', strongest_economy: 'قوی‌ترین اقتصاد', technology_leader: 'پیشتاز فناوری', most_developed: 'توسعه‌یافته‌ترین کشور',
  best_diplomatic_network: 'بهترین شبکهٔ تجاری', highest_welfare: 'بالاترین رفاه عمومی', nation: 'کشور', score: 'امتیاز',
  weights_note: 'هر بخش به صدک میان ۱۹۵ کشور تبدیل می‌شود تا کشورهای کوچک هم با تخصص پیشتاز شوند. وزن‌ها: اقتصاد ۲۵٪، فناوری ۲۰٪، توسعه ۲۰٪، رفاه ۱۵٪، شبکهٔ تجاری ۱۰٪، زیرساخت ۱۰٪.',
  global_chat: 'گفت‌وگوی جهانی', national_chat: 'گفت‌وگوی ملی', notifications: 'اعلان‌ها', write_message: 'پیامی بنویسید…', mark_read: 'همه خوانده شد', nothing_yet: 'هنوز چیزی نیست.',
  profile: 'پروفایل بازیکن', display_name: 'نام نمایشی', avatar: 'نماد', language: 'زبان', bio: 'دربارهٔ من', stats: 'آمار', contribution: 'مشارکت', trades: 'معاملات', shifts: 'شیفت‌های کار',
  activity: 'فعالیت', member_since: 'عضو از', tick: 'دور', next_tick: 'دور بعدی', players: 'بازیکن', online: 'آنلاین', saved: 'ذخیره شد',
  n_order_fill: 'سفارش شما انجام شد: {qty} {res} به {price}', n_role_assigned: 'شما اکنون {role} هستید', n_trade_offer: 'یک پیشنهاد معامله دریافت کردید', n_trade_accepted: 'پیشنهاد شما پذیرفته شد',
  n_trade_declined: 'پیشنهاد شما رد شد', n_trade_expired: 'پیشنهاد شما منقضی شد و بازگردانده شد', n_project_completed: 'پروژه تمام شد: {kind}',
  res_oil: 'نفت', res_gas: 'گاز طبیعی', res_wheat: 'گندم', res_rice: 'برنج', res_iron: 'آهن', res_copper: 'مس', res_gold: 'طلا', res_lithium: 'لیتیم', res_steel: 'فولاد', res_electronics: 'الکترونیک',
  cont_AF: 'آفریقا', cont_AS: 'آسیا', cont_EU: 'اروپا', cont_NA: 'آمریکای شمالی', cont_SA: 'آمریکای جنوبی', cont_OC: 'اقیانوسیه',
  k_education: 'آموزش', k_healthcare: 'بهداشت', k_infrastructure: 'زیرساخت', k_technology: 'فناوری', k_facility: 'تأسیسات: {res}',
  produced: '{n} {res} تولید شد. سهم شما {kept}، سهم کشور {nation}.', joined: 'خوش آمدید، شهروند {name}!', interim_note: 'انتخابات در مرحلهٔ بعدی اضافه می‌شود. تا آن زمان نخستین شهروند رئیس‌جمهور موقت است.',
  fictional_note: 'همهٔ دولت‌ها، آمارها و رویدادهای این بازی سازوکارهای خیالی بازی هستند.', economy: 'اقتصاد', development: 'توسعه', welfare: 'رفاه', diplomacy: 'شبکهٔ تجاری',
  confirm_move: 'کشورتان را عوض می‌کنید؟ هر مقام دولتی را از دست می‌دهید و باید پیش از انتقال دوباره صبر کنید.', err_network: 'خطای شبکه — دوباره تلاش کنید.',
};

// Dari: shares Persian script and most vocabulary; Afghan usage differs in places.
const prs = {
  ...fa,
  brand_tag: 'یک سیاره. ۱۹۵ ملت. یک جهان زنده.',
  nav_nation: 'کشور من', nav_profile: 'پروفایل', register: 'ساختن حساب', password: 'رمز',
  loading: 'در حال بار شدن…', president: 'رئیس جمهور', minister_economy: 'وزیر اقتصاد', minister_development: 'وزیر انکشاف',
  indices: 'انکشاف', projects: 'پروژه‌های انکشافی', development: 'انکشاف', minister: 'وزیر', healthcare: 'صحت', k_healthcare: 'صحت',
  most_developed: 'انکشاف‌یافته‌ترین کشور', wallet: 'بکس پول', from_wallet: 'از بکس پول من', ready: 'آماده', rest: 'استراحت',
  work: 'یک نوبت کار', shifts: 'نوبت‌های کار', send: 'فرستادن', save: 'ثبت', saved: 'ثبت شد', online: 'آنلاین',
  weights_note: 'هر بخش به صدک در میان ۱۹۵ کشور تبدیل می‌شود تا کشورهای کوچک هم با تخصص پیش‌تاز شوند. وزن‌ها: اقتصاد ۲۵٪، تکنالوژی ۲۰٪، انکشاف ۲۰٪، رفاه ۱۵٪، شبکهٔ تجارتی ۱۰٪، زیربنا ۱۰٪.',
  technology: 'تکنالوژی', k_technology: 'تکنالوژی', technology_leader: 'پیش‌تاز تکنالوژی', infrastructure: 'زیربنا', k_infrastructure: 'زیربنا',
  diplomacy: 'شبکهٔ تجارتی', best_diplomatic_network: 'بهترین شبکهٔ تجارتی', trades: 'تجارت‌ها', recent_trades: 'تجارت‌های اخیر',
};

export const LANGS = { en: { name: 'English', dir: 'ltr', locale: 'en', dict: en }, de: { name: 'Deutsch', dir: 'ltr', locale: 'de', dict: de },
  fa: { name: 'فارسی', dir: 'rtl', locale: 'fa', dict: fa }, prs: { name: 'دری', dir: 'rtl', locale: 'fa-AF', dict: prs } };

let current = 'en';
export function setLang(l) {
  current = LANGS[l] ? l : 'en';
  try { localStorage.setItem('wtln_lang', current); } catch { /* storage may be unavailable */ }
  document.documentElement.lang = current === 'prs' ? 'fa-AF' : current;
  document.documentElement.dir = LANGS[current].dir;
}
export function getLang() { return current; }
export function initialLang() {
  try { const s = localStorage.getItem('wtln_lang'); if (s && LANGS[s]) return s; } catch { /* ignore */ }
  return 'en';
}
export function t(key, vars) {
  let s = LANGS[current].dict[key] ?? en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, v);
  return s;
}
const nfCache = {};
export function num(n, digits = 0) {
  const key = current + digits;
  nfCache[key] ??= new Intl.NumberFormat(LANGS[current].locale, { maximumFractionDigits: digits, minimumFractionDigits: digits });
  return nfCache[key].format(n);
}
/** centi-WCU → formatted WCU */
export function wcu(c, digits = 2) { return num(Number(c) / 100, digits) + ' WCU'; }
export function countryName(iso2, fallback) {
  try { return new Intl.DisplayNames([LANGS[current].locale], { type: 'region' }).of(iso2) ?? fallback; } catch { return fallback; }
}
export function dateTime(ms) {
  return new Intl.DateTimeFormat(LANGS[current].locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ms));
}
export function resName(code) { return t('res_' + code); }
