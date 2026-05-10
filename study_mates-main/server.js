const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

const HOST = "0.0.0.0";
const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = __dirname;
const DATA_DIR = path.join(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const eventStreams = new Map();
const autoReplyTimers = new Map();

const DISCIPLINE_KEYS = [
  'Информатика',
  'Математика',
  'Теория вероятностей',
  'Математический анализ',
  'Программирование',
  'Базы данных',
  'Электротехника',
  'Химия',
  'Экология',
  'Физика',
  'История',
  'Правоведение',
  'Экономика'
];

function createDisciplinesMap(active = []) {
  const activeSet = new Set(active);
  return Object.fromEntries(DISCIPLINE_KEYS.map(name => [name, activeSet.has(name)]));
}

function normalizeDisciplines(input = {}) {
  return Object.fromEntries(
    DISCIPLINE_KEYS.map(name => [name, Boolean(input?.[name])])
  );
}

function sanitizeAvatarData(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed.startsWith('data:image/')) {
    return null;
  }
  if (/[<>"']/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

function createProfile(overrides = {}) {
  const source = overrides || {};
  return {
    name: typeof source.name === 'string' ? source.name : '',
    surname: typeof source.surname === 'string' ? source.surname : '',
    email: typeof source.email === 'string' ? source.email : '',
    birth: typeof source.birth === 'string' ? source.birth : '',
    group: typeof source.group === 'string' ? source.group : '',
    gender: typeof source.gender === 'string' ? source.gender : 'не указан',
    meetFormat: source.meetFormat === 'offline' ? 'offline' : 'online',
    about: typeof source.about === 'string' ? source.about : '',
    studyGoal: typeof source.studyGoal === 'string' ? source.studyGoal : ''
  };
}

function makeId(prefix) {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

function timestamp() {
  return new Date().toISOString();
}

function readableTime(date = new Date()) {
  return date.toLocaleString('ru-RU');
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, user) {
  if (!user.passwordSalt || !user.passwordHash) {
    return false;
  }
  const hash = crypto.scryptSync(password, user.passwordSalt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(user.passwordHash, 'hex'));
}

function createSeedUser(data) {
  return {
    id: data.id,
    email: data.email,
    passwordHash: '',
    passwordSalt: '',
    createdAt: data.createdAt || new Date().toISOString(),
    avatarData: sanitizeAvatarData(data.avatarData),
    profile: createProfile({
      name: data.name,
      surname: data.surname,
      email: data.email,
      birth: data.birth,
      group: data.group,
      gender: data.gender,
      meetFormat: data.meetFormat,
      about: data.about,
      studyGoal: data.studyGoal
    }),
    disciplines: createDisciplinesMap(data.disciplines)
  };
}

function createDefaultStore() {
  const now = timestamp();
  return {
    version: 2,
    users: [
      createSeedUser({
        id: 'seed_alina',
        email: 'alina@studymates.ru',
        name: 'Алина',
        surname: 'Серова',
        birth: '12.03.2005',
        group: 'АВТФ, АВ-31',
        gender: 'женский',
        meetFormat: 'online',
        about: 'Люблю разбирать сложные темы по шагам и собирать аккуратные конспекты перед сессией.',
        studyGoal: 'Ищу напарника на регулярные созвоны два раза в неделю.',
        disciplines: ['Программирование', 'Математический анализ', 'Информатика'],
        createdAt: now
      }),
      createSeedUser({
        id: 'seed_timur',
        email: 'timur@studymates.ru',
        name: 'Тимур',
        surname: 'Каримов',
        birth: '04.10.2004',
        group: 'МТС, ИГ-53',
        gender: 'мужской',
        meetFormat: 'offline',
        about: 'Нравится готовиться в библиотеке, быстро закрывать домашки и делить задачи без лишней суеты.',
        studyGoal: 'Хочу найти спокойного напарника для баз данных и Python.',
        disciplines: ['Базы данных', 'Программирование', 'Математика'],
        createdAt: now
      }),
      createSeedUser({
        id: 'seed_nika',
        email: 'nika@studymates.ru',
        name: 'Ника',
        surname: 'Орлова',
        birth: '28.07.2006',
        group: 'ФБ, АУФ-777',
        gender: 'женский',
        meetFormat: 'online',
        about: 'Предпочитаю тихий темп, понятные объяснения и совместные чек-листы перед зачетами.',
        studyGoal: 'Готова помогать по химии и экологии, если нужна системная подготовка.',
        disciplines: ['Химия', 'Экология', 'Физика'],
        createdAt: now
      })
    ],
    chats: [],
    sessions: {}
  };
}

function ensureStore() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  if (!fs.existsSync(STORE_PATH)) {
    fs.writeFileSync(STORE_PATH, JSON.stringify(createDefaultStore(), null, 2));
  }
}

function migrateLegacyStore(legacy) {
  const store = createDefaultStore();
  if (!legacy || typeof legacy !== 'object') {
    return store;
  }

  const legacyEmail = legacy.profile?.email || 'demo@studymates.ru';
  const me = createSeedUser({
    id: 'legacy_demo',
    email: legacyEmail,
    name: legacy.profile?.name || 'Крис',
    surname: legacy.profile?.surname || 'Крисс',
    birth: legacy.profile?.birth || '18.05.2006',
    group: legacy.profile?.group || 'АВТФ, AA-88',
    gender: legacy.profile?.gender || 'не указан',
    meetFormat: legacy.profile?.meetFormat || 'online',
    about: 'Люблю готовиться в команде и быстро раскладывать сложные темы по полочкам.',
    studyGoal: 'Хочу быстро собрать рабочую команду для подготовки.',
    disciplines: Object.entries(legacy.disciplines || {})
      .filter(([, value]) => Boolean(value))
      .map(([key]) => (key === 'Базис данных' ? 'Базы данных' : key)),
    createdAt: new Date().toISOString()
  });
  me.avatarData = legacy.avatarData || null;
  store.users.unshift(me);
  return store;
}

function loadStore() {
  ensureStore();
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed.version === 2 && Array.isArray(parsed.users)) {
      return {
        version: 2,
        users: parsed.users.map(user => ({
          ...user,
          avatarData: sanitizeAvatarData(user.avatarData),
          profile: createProfile({ ...(user.profile || {}), email: user.email || user.profile?.email || '' }),
          disciplines: normalizeDisciplines(user.disciplines || {})
        })),
        chats: Array.isArray(parsed.chats)
          ? parsed.chats.map(chat => ({
              ...chat,
              messages: Array.isArray(chat.messages)
                ? chat.messages.map(message => ({
                    ...message,
                    createdAt: message.createdAt || chat.createdAt || timestamp()
                  }))
                : []
            }))
          : [],
        sessions: parsed.sessions && typeof parsed.sessions === 'object' ? parsed.sessions : {}
      };
    }

    const migrated = migrateLegacyStore(parsed);
    saveStore(migrated);
    return migrated;
  } catch {
    const fallback = createDefaultStore();
    saveStore(fallback);
    return fallback;
  }
}

function saveStore(store) {
  fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2));
}

function sendJson(res, statusCode, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...headers
  });
  res.end(body);
}

function sendEvent(res, eventName, payload) {
  res.write(`event: ${eventName}\n`);
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function sendFile(res, filePath) {
  fs.readFile(filePath, (error, data) => {
    if (error) {
      sendJson(res, 404, { error: 'File not found' });
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const mimeTypes = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.svg': 'image/svg+xml',
      '.ico': 'image/x-icon'
    };

    res.writeHead(200, {
      'Content-Type': mimeTypes[ext] || 'application/octet-stream',
      'Content-Length': data.length
    });
    res.end(data);
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 5 * 1024 * 1024) {
        reject(new Error('Request body too large'));
      }
    });
    req.on('end', () => {
      if (!body) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  return Object.fromEntries(
    header
      .split(';')
      .map(item => item.trim())
      .filter(Boolean)
      .map(item => {
        const index = item.indexOf('=');
        return [item.slice(0, index), decodeURIComponent(item.slice(index + 1))];
      })
  );
}

function isUserOnline(userId) {
  return Boolean(eventStreams.get(userId)?.size);
}

function onlineUserIds() {
  return Array.from(eventStreams.entries())
    .filter(([, streams]) => streams.size)
    .map(([userId]) => userId);
}

function registerEventStream(userId, res) {
  if (!eventStreams.has(userId)) {
    eventStreams.set(userId, new Set());
  }
  eventStreams.get(userId).add(res);
}

function unregisterEventStream(userId, res) {
  const streams = eventStreams.get(userId);
  if (!streams) {
    return;
  }
  streams.delete(res);
  if (!streams.size) {
    eventStreams.delete(userId);
  }
}

function broadcastEvent(userIds, eventName, payloadOrFactory) {
  const ids = [...new Set(userIds.filter(Boolean))];
  ids.forEach(userId => {
    const streams = eventStreams.get(userId);
    if (!streams?.size) {
      return;
    }
    const payload = typeof payloadOrFactory === 'function' ? payloadOrFactory(userId) : payloadOrFactory;
    for (const stream of streams) {
      try {
        sendEvent(stream, eventName, payload);
      } catch {
        unregisterEventStream(userId, stream);
      }
    }
  });
}
function saveStore(store) {
  try {
    fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2));
  } catch (e) {
    console.error('Save failed:', e);
  }
}
function broadcastPresence(store) {
  broadcastEvent(
    Array.from(eventStreams.keys()),
    'presence:update',
    {
      onlineUserIds: onlineUserIds(),
      stats: {
        totalUsers: store.users.length,
        onlineUsers: onlineUserIds().length
      }
    }
  );
}

function createSession(userId, store) {
  const sessionId = crypto.randomBytes(24).toString('hex');
  store.sessions[sessionId] = {
    userId,
    createdAt: new Date().toISOString()
  };
  return sessionId;
}

function destroySession(sessionId, store) {
  if (sessionId && store.sessions[sessionId]) {
    delete store.sessions[sessionId];
  }
}

function getCurrentUser(req, store) {
  const cookies = parseCookies(req);
  const session = store.sessions[cookies.sid];
  if (!session) {
    return null;
  }
  return store.users.find(user => user.id === session.userId) || null;
}

function getAge(birth) {
  if (!birth || typeof birth !== 'string') {
    return null;
  }
  const parts = birth.split('.');
  if (parts.length !== 3) {
    return null;
  }
  const [day, month, year] = parts.map(Number);
  if (!day || !month || !year) {
    return null;
  }
  const today = new Date();
  let age = today.getFullYear() - year;
  const birthdayThisYearPassed =
    today.getMonth() + 1 > month ||
    (today.getMonth() + 1 === month && today.getDate() >= day);
  if (!birthdayThisYearPassed) {
    age -= 1;
  }
  return age > 0 ? age : null;
}

function selectedDisciplines(disciplines) {
  return Object.entries(disciplines || {})
    .filter(([, value]) => Boolean(value))
    .map(([name]) => name);
}

function sanitizeMe(user) {
  return {
    id: user.id,
    email: user.email,
    avatarData: sanitizeAvatarData(user.avatarData),
    profile: { ...createProfile(user.profile), email: user.email },
    disciplines: normalizeDisciplines(user.disciplines || {})
  };
}

function sanitizeCandidate(user, me) {
  const mine = new Set(selectedDisciplines(me?.disciplines || {}));
  const theirs = selectedDisciplines(user.disciplines || {});
  const common = theirs.filter(name => mine.has(name));
  const scoreBase = common.length * 25 + (user.profile.meetFormat === me?.profile?.meetFormat ? 20 : 0);
  const score = Math.min(98, Math.max(24, scoreBase || 32));

  return {
    id: user.id,
    name: user.profile.name || user.email,
    surname: user.profile.surname || '',
    age: getAge(user.profile.birth),
    group: user.profile.group || 'Группа не указана',
    about: user.profile.about || 'Пока без описания, но уже в поиске напарника.',
    studyGoal: user.profile.studyGoal || 'Открыт к совместной подготовке.',
    meetFormat: user.profile.meetFormat || 'online',
    avatarData: sanitizeAvatarData(user.avatarData),
    badges: theirs.slice(0, 4),
    commonDisciplines: common,
    matchScore: score,
    isOnline: isUserOnline(user.id)
  };
}

function chatCompanion(chat, meId, store) {
  const companionId = chat.participantIds.find(id => id !== meId);
  return store.users.find(user => user.id === companionId) || null;
}

function sanitizeChat(chat, meId, store) {
  const companion = chatCompanion(chat, meId, store);
  return {
    id: chat.id,
    companion: companion
        ? {
          id: companion.id,
          name: companion.profile.name || companion.email,
          group: companion.profile.group || 'Группа не указана',
          avatarData: sanitizeAvatarData(companion.avatarData),
          isOnline: isUserOnline(companion.id)
        }
      : {
          id: 'unknown',
          name: 'Неизвестный пользователь',
          group: '',
          avatarData: null,
          isOnline: false
        },
    messages: (chat.messages || []).map(message => ({
      id: message.id,
      senderId: message.senderId,
      text: message.text,
      time: message.time,
      createdAt: message.createdAt || chat.createdAt || timestamp()
    })),
    lastMessage: chat.messages?.length ? chat.messages[chat.messages.length - 1].text : '',
    lastMessageAt: chat.messages?.length
      ? (chat.messages[chat.messages.length - 1].createdAt || chat.createdAt || timestamp())
      : (chat.createdAt || timestamp())
  };
}

function sortChatsForUser(chats, meId, store) {
  return chats
    .map(chat => sanitizeChat(chat, meId, store))
    .sort((a, b) => String(b.lastMessageAt).localeCompare(String(a.lastMessageAt)));
}

function broadcastDirectoryUpdate(store) {
  broadcastEvent(
    Array.from(eventStreams.keys()),
    'directory:update',
    userId => {
      const viewer = store.users.find(item => item.id === userId);
      if (!viewer) {
        return { candidates: [], stats: { totalUsers: store.users.length, onlineUsers: onlineUserIds().length } };
      }
      return {
        candidates: store.users
          .filter(user => user.id !== viewer.id)
          .map(user => sanitizeCandidate(user, viewer))
          .sort((a, b) => b.matchScore - a.matchScore),
        stats: {
          totalUsers: store.users.length,
          onlineUsers: onlineUserIds().length
        }
      };
    }
  );
}

function broadcastChatUpdate(store, chat) {
  broadcastEvent(chat.participantIds || [], 'chat:update', userId => ({
    chat: sanitizeChat(chat, userId, store)
  }));
}

function broadcastUserChatsUpdate(store, userId) {
  store.chats
    .filter(chat => (chat.participantIds || []).includes(userId))
    .forEach(chat => broadcastChatUpdate(store, chat));
}

function seedReplyText(seedUser, incomingText) {
  const text = String(incomingText || '').toLowerCase();
  if (text.includes('завтра')) {
    return 'Завтра звучит отлично. Я смогу после 18:30, если тебе подходит.';
  }
  if (text.includes('созвон') || text.includes('звон')) {
    return 'За созвон обеими руками. Давай коротко спишемся по времени и соберем список тем.';
  }
  if (text.includes('мат') || text.includes('анализ')) {
    return 'С матанализом помогу, особенно если заранее накидаем задачи, которые хочется разобрать.';
  }
  if (text.includes('python') || text.includes('баз')) {
    return 'Отлично, можем начать с практики и потом добить теорию по ходу.';
  }
  return 'Мне нравится такой план. Давай выберем удобное время и определим, с чего начинаем.';
}

function scheduleSeedReply(store, chat, senderId, text) {
  const companionId = (chat.participantIds || []).find(id => id !== senderId);
  const seedUser = store.users.find(user => user.id === companionId && user.id.startsWith('seed_'));
  if (!seedUser) {
    return;
  }

  if (autoReplyTimers.has(chat.id)) {
    clearTimeout(autoReplyTimers.get(chat.id));
  }

  const timer = setTimeout(() => {
    const freshStore = loadStore();
    const freshChat = freshStore.chats.find(item => item.id === chat.id);
    const freshSeed = freshStore.users.find(user => user.id === companionId);
    if (!freshChat || !freshSeed) {
      autoReplyTimers.delete(chat.id);
      return;
    }

    freshChat.messages.push({
      id: makeId('msg'),
      senderId: freshSeed.id,
      text: seedReplyText(freshSeed, text),
      time: readableTime(),
      createdAt: timestamp()
    });
    saveStore(freshStore);
    broadcastChatUpdate(freshStore, freshChat);
    autoReplyTimers.delete(chat.id);
  }, 1600 + Math.floor(Math.random() * 1200));

  autoReplyTimers.set(chat.id, timer);
}

function getOrCreateChat(me, candidateId, store) {
  const candidate = store.users.find(user => user.id === candidateId);
  if (!candidate || candidate.id === me.id) {
    return null;
  }

  let chat = store.chats.find(item => {
    const pair = new Set(item.participantIds || []);
    return pair.has(me.id) && pair.has(candidateId) && pair.size === 2;
  });

  if (!chat) {
    chat = {
      id: makeId('chat'),
      participantIds: [me.id, candidateId],
      messages: [],
      createdAt: timestamp()
    };

    store.chats.push(chat);

    
    saveStore(store);
  }

  return chat;
}
function requireAuth(req, res, store) {
  const user = getCurrentUser(req, store);
  if (!user) {
    sendJson(res, 401, { error: 'Auth required' });
    return null;
  }
  return user;
}

async function handleApi(req, res, pathname) {
  const store = loadStore();

  if (req.method === 'GET' && pathname === '/api/bootstrap') {
    const me = getCurrentUser(req, store);
    if (!me) {
      sendJson(res, 200, {
        authenticated: false,
        stats: {
          totalUsers: store.users.length,
          onlineUsers: onlineUserIds().length
        }
      });
      return true;
    }

    const candidates = store.users
      .filter(user => user.id !== me.id)
      .map(user => sanitizeCandidate(user, me))
      .sort((a, b) => b.matchScore - a.matchScore);
    const chats = sortChatsForUser(
      store.chats.filter(chat => (chat.participantIds || []).includes(me.id)),
      me.id,
      store
    );

    sendJson(res, 200, {
      authenticated: true,
      me: sanitizeMe(me),
      candidates,
      chats,
      stats: {
        totalUsers: store.users.length,
        activeChats: chats.length,
        onlineUsers: onlineUserIds().length
      }
    });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/events') {
    const me = requireAuth(req, res, store);
    if (!me) return true;

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive'
    });
    res.write('\n');

    registerEventStream(me.id, res);
    sendEvent(res, 'connected', {
      onlineUserIds: onlineUserIds(),
      stats: {
        totalUsers: store.users.length,
        onlineUsers: onlineUserIds().length
      }
    });
    broadcastPresence(store);

    const heartbeat = setInterval(() => {
      try {
        res.write(': heartbeat\n\n');
      } catch {
        clearInterval(heartbeat);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unregisterEventStream(me.id, res);
      broadcastPresence(store);
    });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/auth/register') {
    const body = await readBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const name = String(body.name || '').trim();

    if (!email || !email.includes('@')) {
      sendJson(res, 400, { error: 'Введите корректную почту.' });
      return true;
    }
    if (password.length < 6) {
      sendJson(res, 400, { error: 'Пароль должен быть не короче 6 символов.' });
      return true;
    }
    if (store.users.some(user => user.email.toLowerCase() === email)) {
      sendJson(res, 409, { error: 'Пользователь с такой почтой уже существует.' });
      return true;
    }

    const { salt, hash } = hashPassword(password);
    const user = {
      id: makeId('user'),
      email,
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: new Date().toISOString(),
      avatarData: null,
      profile: createProfile({
        name: name || 'Новый студент',
        email
      }),
      disciplines: createDisciplinesMap()
    };
    store.users.push(user);
    const sessionId = createSession(user.id, store);
    saveStore(store);
    broadcastDirectoryUpdate(store);
    broadcastPresence(store);

    sendJson(
      res,
      201,
      { ok: true, me: sanitizeMe(user) },
      { 'Set-Cookie': `sid=${sessionId}; Path=/; HttpOnly; SameSite=Lax` }
    );
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/auth/login') {
    const body = await readBody(req);
    const email = String(body.email || '').toLowerCase();
    const password = String(body.password || '');
    const user = store.users.find(item => item.email.toLowerCase() === email);

    if (!user || !verifyPassword(password, user)) {
      sendJson(res, 401, { error: 'Неверная почта или пароль.' });
      return true;
    }

    const sessionId = createSession(user.id, store);
    saveStore(store);
    broadcastPresence(store);
    sendJson(
      res,
      200,
      { ok: true, me: sanitizeMe(user) },
      { 'Set-Cookie': `sid=${sessionId}; Path=/; HttpOnly; SameSite=Lax` }
    );
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/auth/logout') {
    const cookies = parseCookies(req);
    destroySession(cookies.sid, store);
    saveStore(store);
    broadcastPresence(store);
    sendJson(
      res,
      200,
      { ok: true },
      { 'Set-Cookie': 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' }
    );
    return true;
  }

  if (req.method === 'PUT' && pathname === '/api/me/profile') {
    const me = requireAuth(req, res, store);
    if (!me) return true;

    const body = await readBody(req);
    me.profile = createProfile({
      ...me.profile,
      ...(body.profile || {}),
      email: me.email
    });
    if (Object.prototype.hasOwnProperty.call(body, 'avatarData')) {
      me.avatarData = sanitizeAvatarData(body.avatarData);
    }
    saveStore(store);
    broadcastDirectoryUpdate(store);
    broadcastUserChatsUpdate(store, me.id);
    sendJson(res, 200, { me: sanitizeMe(me) });
    return true;
  }

  if (req.method === 'PUT' && pathname === '/api/me/disciplines') {
    const me = requireAuth(req, res, store);
    if (!me) return true;

    const body = await readBody(req);
    me.disciplines = normalizeDisciplines(body.disciplines || {});
    saveStore(store);
    broadcastDirectoryUpdate(store);
    sendJson(res, 200, { disciplines: me.disciplines });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/candidates') {
    const me = requireAuth(req, res, store);
    if (!me) return true;

    const candidates = store.users
      .filter(user => user.id !== me.id)
      .map(user => sanitizeCandidate(user, me))
      .sort((a, b) => b.matchScore - a.matchScore);
    sendJson(res, 200, candidates);
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/chats') {
    const me = requireAuth(req, res, store);
    if (!me) return true;

    const chats = sortChatsForUser(
      store.chats.filter(chat => (chat.participantIds || []).includes(me.id)),
      me.id,
      store
    );
    sendJson(res, 200, chats);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/chats') {
    const me = requireAuth(req, res, store);
    if (!me) return true;

    const body = await readBody(req);
    const chat = getOrCreateChat(me, body.candidateId, store);
    if (!chat) {
      sendJson(res, 404, { error: 'Кандидат не найден.' });
      return true;
    }
    saveStore(store);
    broadcastChatUpdate(store, chat);
    sendJson(res, 200, sanitizeChat(chat, me.id, store));
    return true;
  }

  const messageMatch = pathname.match(/^\/api\/chats\/([^/]+)\/messages$/);
  if (messageMatch && req.method === 'POST') {
    const me = requireAuth(req, res, store);
    if (!me) return true;

    const chatId = decodeURIComponent(messageMatch[1]);
    const body = await readBody(req);
    const text = String(body.text || '').trim();
    const chat = store.chats.find(item => item.id === chatId && (item.participantIds || []).includes(me.id));

    if (!chat) {
      sendJson(res, 404, { error: 'Чат не найден.' });
      return true;
    }
    if (!text) {
      sendJson(res, 400, { error: 'Введите текст сообщения.' });
      return true;
    }

    chat.messages.push({
      id: makeId('msg'),
      senderId: me.id,
      text,
      time: readableTime(),
      createdAt: timestamp()
    });
    saveStore(store);
    broadcastChatUpdate(store, chat);
    scheduleSeedReply(store, chat, me.id, text);
    sendJson(res, 200, sanitizeChat(chat, me.id, store));
    return true;
  }

  return false;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const pathname = decodeURIComponent(url.pathname);

    if (pathname.startsWith('/api/')) {
      const handled = await handleApi(req, res, pathname);
      if (!handled) {
        sendJson(res, 404, { error: 'API route not found' });
      }
      return;
    }

    const requestedPath = pathname === '/' ? '/index.html' : pathname;
    const normalizedPath = path.normalize(requestedPath).replace(/^(\.\.[/\\])+/, '');
    const filePath = path.join(PUBLIC_DIR, normalizedPath);

    if (!filePath.startsWith(PUBLIC_DIR)) {
      sendJson(res, 403, { error: 'Forbidden' });
      return;
    }

    sendFile(res, filePath);
  } catch (error) {
    sendJson(res, 500, { error: error.message || 'Internal server error' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`StudyMates server is running at http://${HOST}:${PORT}`);
});
