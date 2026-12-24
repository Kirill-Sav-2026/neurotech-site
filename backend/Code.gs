/**
 * NeuroTech: связь сайта с таблицей «NeuroTech_Данные».
 * Публикация: Развернуть → Новое развертывание → Веб-приложение,
 * запуск «от моего имени», доступ «Все».
 */
const SPREADSHEET_ID = 'ВСТАВЬТЕ_ID_ТАБЛИЦЫ';
const CODES_ID = 'ВСТАВЬТЕ_ID_ТАБЛИЦЫ_ПРОМОКОДОВ'; // таблица «NeuroTech_Промокоды»
const ADMIN_PASSWORD = 'ВСТАВЬТЕ_ПАРОЛЬ_АДМИНА'; // пароль для логина «Админ». После смены опубликуйте новую версию
const ADMIN = '@admin'; // внутреннее имя сессии: зарегистрировать такой логин нельзя
const SESSION = 21600; // вход действует 6 часов
const SERVICES = {
  'Сборка ПК': 'Сборка ПК',
  'Ремонт / диагностика': 'Диагностика',
  'Апгрейд': 'Ремонт и замена комплектующих',
  'Для бизнеса': 'Обслуживание техники малого бизнеса',
  'Вопрос': 'Консультация' // кнопка «Написать нам»
};

function doGet() { return out({ ok: true, service: 'NeuroTech', version: 7 }); }

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    const actions = { register: register, login: login, adminLogin: adminLogin, me: me, logout: logout, order: order, status: status, analytics: analytics };
    if (!Object.prototype.hasOwnProperty.call(actions, d.action)) throw new UserError('Неизвестный запрос.');
    return out(actions[d.action](d));
  } catch (err) {
    if (err instanceof UserError) return out({ error: err.message });
    console.error(err.stack || err);
    return out({ error: 'Сервер временно недоступен. Попробуйте ещё раз.' });
  }
}

class UserError extends Error {}
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* ---------- Таблица ---------- */
function table(name, id) {
  const sheet = SpreadsheetApp.openById(id || SPREADSHEET_ID).getSheetByName(name);
  const v = sheet.getDataRange().getValues(), head = v[0].map(String);
  const rows = v.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
  return { sheet: sheet, head: head, rows: rows };
}
// Апостроф сохраняет ввод как текст: формула из формы сайта не выполнится
function text(v) { return v ? "'" + v : ''; }
function append(t, o) {
  let n = t.rows.length; // пропускаем пустые строки в конце
  while (n > 0 && !t.rows[n - 1][t.head[0]]) n--;
  t.sheet.getRange(n + 2, 1, 1, t.head.length).setValues([t.head.map(h => o[h] === undefined ? '' : o[h])]);
}
function locked(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new UserError('Сайт сейчас занят. Попробуйте ещё раз.');
  try { const r = fn(); SpreadsheetApp.flush(); return r; } finally { lock.releaseLock(); }
}

/* ---------- Проверки ---------- */
function str(v, max, label, required) {
  const s = String(v === undefined || v === null ? '' : v).trim();
  if (required && !s) throw new UserError('Заполните поле: ' + label + '.');
  if (s.length > max) throw new UserError('Слишком длинное значение: ' + label + '.');
  return s;
}
function loginName(v) {
  const s = str(v, 30, 'логин', true).toLowerCase();
  if (!/^[a-z0-9_.-]{3,30}$/.test(s)) throw new UserError('Логин: от 3 латинских букв, цифр, точек, дефисов или подчёркиваний.');
  return s;
}
function passKey(v) {
  if (!/^[0-9a-f]{64}$/.test(String(v))) throw new UserError('Неверный запрос.');
  return String(v);
}
function limit(key, max, seconds) {
  const c = CacheService.getScriptCache(), n = Number(c.get('l:' + key) || 0);
  if (n >= max) throw new UserError('Слишком много попыток. Подождите немного и повторите.');
  c.put('l:' + key, String(n + 1), seconds);
}

/* ---------- Аккаунты: пароли в таблицу не попадают ---------- */
function props() { return PropertiesService.getScriptProperties(); }
function secret() {
  let s = props().getProperty('secret');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props().setProperty('secret', s); }
  return s;
}
function sign(s) { return Utilities.base64Encode(Utilities.computeHmacSha256Signature(s, secret())); }
function client(login) { return table('Клиенты').rows.find(r => String(r['Логин']) === login); }
function open(login) {
  const token = Utilities.getUuid() + Utilities.getUuid();
  CacheService.getScriptCache().put('s:' + sign(token), login, SESSION);
  return { token: token, user: profile(login) };
}
function session(token) {
  const login = token ? CacheService.getScriptCache().get('s:' + sign(String(token))) : null;
  return login && (login === ADMIN || client(login)) ? login : null;
}
function profile(login) {
  if (login === ADMIN) return { name: 'Админ', promo: '', promoUsed: false, admin: true, orders: [] };
  const c = client(login), orders = table('Заказы').rows;
  return {
    name: String(c['Имя']), promo: String(c['Промокод']), promoUsed: codeUsed(String(c['Промокод'])),
    orders: table('Заявки').rows.filter(r => String(r['Логин клиента']) === login).reverse().slice(0, 20)
      .map(r => ({ n: String(r['№ заявки']), type: String(r['Услуга']), status: requestStatus(r, orders) }))
  };
}
// Выдаёт первый свободный код. Вызывать только внутри locked(), иначе один код могут получить двое
function issueCode(login, email) {
  const t = table('Промокоды', CODES_ID), i = t.rows.findIndex(r => r['Промокод'] && String(r['Статус']) === 'Свободен');
  if (i < 0) return ''; // коды закончились: регистрация проходит без промокода
  const o = Object.assign({}, t.rows[i], { 'Статус': 'Выдан', 'Логин клиента': text(login), 'Почта клиента': text(email), 'Дата выдачи': new Date() });
  t.sheet.getRange(i + 2, 1, 1, t.head.length).setValues([t.head.map(h => o[h])]);
  return String(o['Промокод']);
}
// Код одноразовый. Чтобы вернуть его клиенту, поставьте статус «Выдан» в таблице промокодов
function codeUsed(code) {
  return !!code && table('Промокоды', CODES_ID).rows.some(r => String(r['Промокод']) === code && String(r['Статус']) === 'Использован');
}
function useCode(code, c, n) {
  const t = table('Промокоды', CODES_ID), i = t.rows.findIndex(r => String(r['Промокод']) === code);
  const o = Object.assign({ 'Промокод': code, 'Скидка': 0.25, 'Логин клиента': text(String(c['Логин'])), 'Почта клиента': text(String(c['Почта'])) },
    i < 0 ? {} : t.rows[i], { 'Статус': 'Использован', '№ заявки': n });
  if (i < 0) append(t, o); // код выдан до появления таблицы
  else t.sheet.getRange(i + 2, 1, 1, t.head.length).setValues([t.head.map(h => o[h])]);
}
function register(d) {
  const login = loginName(d.login), name = str(d.name, 60, 'имя', true), email = str(d.email, 100, 'почта', true), key = passKey(d.key);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UserError('Проверьте адрес почты.');
  return locked(() => {
    limit('register', 30, 3600);
    const t = table('Клиенты');
    if (t.rows.some(r => String(r['Логин']) === login)) throw new UserError('Такой логин уже занят.');
    const promo = issueCode(login, email);
    props().setProperty('u:' + login, sign(login + ':' + key));
    append(t, { 'Логин': text(login), 'Имя': text(name), 'Почта': text(email), 'Дата регистрации': new Date(), 'Промокод': promo });
    SpreadsheetApp.flush();
    return open(login);
  });
}
function login(d) {
  const login = loginName(d.login), key = passKey(d.key);
  limit('login:' + login, 10, 900);
  const saved = props().getProperty('u:' + login);
  if (!saved || saved !== sign(login + ':' + key) || !client(login)) throw new UserError('Неверный логин или пароль.');
  CacheService.getScriptCache().remove('l:login:' + login);
  return open(login);
}
function me(d) { const l = session(d.token); return { user: l ? profile(l) : null }; }
function logout(d) { if (d.token) CacheService.getScriptCache().remove('s:' + sign(String(d.token))); return { ok: true }; }

/* ---------- Рабочее пространство админа ---------- */
function adminLogin(d) {
  limit('adminLogin', 10, 900);
  if (ADMIN_PASSWORD.indexOf('ВСТАВЬТЕ') === 0 || String(d.pass) !== ADMIN_PASSWORD) throw new UserError('Неверный логин или пароль.');
  CacheService.getScriptCache().remove('l:adminLogin');
  return open(ADMIN);
}
function analytics(d) {
  const login = session(d.token);
  if (!login) throw new UserError('Вход устарел. Войдите в аккаунт ещё раз.');
  if (login !== ADMIN) throw new UserError('Этот раздел доступен только администратору.');
  limit('analytics', 60, 600);
  const filled = name => { const t = table(name); return t.rows.filter(r => r[t.head[0]] !== ''); };
  return { competitors: filled('Конкуренты'), market: filled('Рынок'), prices: filled('Услуги и цены') };
}

/* ---------- Заявки и статус ---------- */
function order(d) {
  const name = str(d.name, 60, 'имя', true), phone = str(d.phone, 100, 'контакт', true), about = str(d.text, 1000, 'описание');
  const promo = str(d.promo, 20, 'промокод').toUpperCase(), type = String(d.type);
  if (!Object.prototype.hasOwnProperty.call(SERVICES, type)) throw new UserError('Выберите тип заявки.');
  const login = session(d.token), c = login ? client(login) : null;
  if (d.token && !login) throw new UserError('Вход устарел. Войдите в аккаунт ещё раз.');
  if (promo) {
    if (!c) throw new UserError('Чтобы применить промокод, войдите в аккаунт.');
    if (promo !== String(c['Промокод'])) throw new UserError('Промокод не найден. Проверьте его в личном кабинете.');
    if (type !== 'Сборка ПК') throw new UserError('Этот промокод действует только на сборку ПК.');
  }
  return locked(() => {
    limit('order', 60, 3600);
    if (promo && codeUsed(promo)) throw new UserError('Этот промокод уже использован.');
    const t = table('Заявки');
    const last = t.rows.reduce((m, r) => Math.max(m, Number((String(r['№ заявки']).match(/\d+/) || [0])[0])), 0);
    const n = 'З-' + String(last + 1).padStart(4, '0');
    append(t, {
      '№ заявки': n, 'Дата': new Date(), 'Клиент': text(name), 'Контакт': text(phone + (c ? ', ' + c['Почта'] : '')),
      'Тип клиента': type === 'Для бизнеса' ? 'Малый бизнес' : 'Частный клиент', 'Устройство': type === 'Сборка ПК' ? 'ПК' : text(str((d.details || {})['Устройство'], 100, 'устройство')),
      'Услуга': SERVICES[type], 'Описание проблемы': text(type + (about ? ': ' + about : '')), 'Источник': 'Сайт', 'Статус': 'Новая',
      'Комментарий': promo ? 'Промокод ' + promo + ': скидка 25% на работу по сборке' : '', 'Логин клиента': c ? text(login) : ''
    });
    try { saveDetails(n, type, d, promo); } catch (err) { console.error(err.stack || err); } // заявка важнее подробностей
    if (promo) useCode(promo, c, n);
    return { n: n };
  });
}
// Полный текст и характеристики. Новый столбец на листе начнёт заполняться, если сайт пришлёт поле с таким же названием
function saveDetails(n, type, d, promo) {
  const t = table('Детали заявок'), o = {};
  const src = d.details && typeof d.details === 'object' ? d.details : {};
  t.head.filter(h => h && Object.prototype.hasOwnProperty.call(src, h)).forEach(h => {
    const v = src[h];
    o[h] = typeof v === 'number' && isFinite(v) ? v : text(String(v).trim().slice(0, 300));
  });
  Object.assign(o, { '№ заявки': n, 'Дата': new Date(), 'Тип заявки': type, 'Промокод': promo,
    'Текст клиента': text(String(d.comment === undefined ? d.text || '' : d.comment).trim().slice(0, 5000)) });
  append(t, o);
}
// Если заявка стала заказом, показываем статус заказа
function requestStatus(r, orders) {
  const o = orders.find(x => String(x['№ заявки']) === String(r['№ заявки']));
  return o ? 'заказ ' + o['№ заказа'] + ', ' + String(o['Статус']).toLowerCase() : String(r['Статус']).toLowerCase();
}
function status(d) {
  const m = str(d.n, 12, 'номер', true).toUpperCase().match(/^(NT|З|3|Z)\s*-?\s*(\d{1,6})$/);
  if (!m) throw new UserError('Введите номер в виде З-0005 или NT-0001.');
  limit('status', 300, 600);
  const num = m[2].padStart(4, '0'), orders = table('Заказы').rows;
  if (m[1] === 'NT') {
    const o = orders.find(x => String(x['№ заказа']) === 'NT-' + num);
    if (o) return { n: 'NT-' + num, status: String(o['Статус']).toLowerCase() };
  } else {
    const r = table('Заявки').rows.find(x => String(x['№ заявки']) === 'З-' + num);
    if (r) return { n: 'З-' + num, status: requestStatus(r, orders) };
  }
  throw new UserError('Заявка или заказ с таким номером не найдены.');
}
