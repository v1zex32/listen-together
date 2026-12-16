// Переклади інтерфейсу. Щоб додати мову — скопіюй блок і переклади рядки.
const I18N = {
  uk: { name: 'Українська',
    login: "Вхід", register: "Реєстрація", userId: "Твій ID", userIdPh: "наприклад: nadiia", idHint: "ID бачать друзі й шукають тебе за ним. Від 3 до 20 символів: латинські літери, цифри, _", password: "Пароль (від 6 символів)", logout: "Вийти", createRoom: "Створити кімнату", roomNamePh: "Назва кімнати", create: "Створити", joinRoom: "Увійти в кімнату за ID", roomIdPh: "ID кімнати, наприклад K7P2QX", myRooms: "Мої кімнати", findPerson: "Знайти людину за ID", look: "Знайти", friendsTitle: "Мої друзі", noFriends: "Поки немає друзів. Знайди людину за ID і додай.", addFriend: "Додати", removeFriend: "Прибрати", joinTo: "До кімнати", offline: "не в мережі", onlineNoRoom: "в мережі, не в кімнаті", inRoomNamed: "у кімнаті «{room}»", back: "← Головна", inThisRoom: "Хто в кімнаті", err_badId: "ID: від 3 до 20 символів, латинські літери, цифри або _", err_badName: "Напиши своє ім'я", err_badPassword: "Пароль має бути від 6 символів", err_idTaken: "Такий ID вже зайнятий, вибери інший", err_wrongLogin: "Неправильний ID або пароль", err_tooMany: "Забагато спроб, зачекай кілька хвилин", err_noRoom: "Кімнати з таким ID немає", err_noUser: "Людини з таким ID немає", err_self: "Це твій власний ID", err_server: "Щось пішло не так, спробуй ще раз",
    owner: 'творець', ownerIs: 'Творець кімнати: {name}', youOwner: 'Ти творець цієї кімнати',
    settings: 'Що можуть слухачі', s_control: 'Пауза й перемотка', s_add: 'Додавати треки', s_vote: 'Голосувати за пропуск', s_skip: 'Пропускати трек одразу',
    skipNow: 'Пропустити', noRights: 'Цим керує творець кімнати', a_settings: 'Творець змінив налаштування кімнати', a_skippedBy: '{name} пропускає трек',
    tagline: 'Музика з SoundCloud, синхронно з друзями.', yourName: "Твоє ім'я", namePh: 'Надія', room: 'Кімната', roomPh: 'наприклад: party', enter: 'Увійти',
    roomTitle: 'Кімната', invite: 'Запросити друга', urlPh: 'Посилання на трек або плейлист SoundCloud', add: 'Додати',
    tapToSync: 'Натисни, щоб увімкнути звук і підхопити музику кімнати', silence: 'Тут поки тихо. Додай трек вище.',
    back15: '−15 с', fwd15: '+15 с', play: 'Грати', pause: 'Пауза',
    skip: 'Пропустити', unskip: 'Скасувати голос', votes: 'Голоси за пропуск: {n} з {need}',
    upNext: 'Далі в черзі', queueEmpty: 'Черга порожня', addedBy: 'додав(-ла) {name}', remove: 'Прибрати',
    friends: 'Що слухають друзі', here: 'тут', inRoom: 'кімната {room}', nothing: 'нічого не слухає',
    chat: 'Чат кімнати', chatPh: 'Напиши щось…', online: 'На зв’язку', reconnecting: 'Зв’язок загубився, підключаюся знову…',
    linkCopied: 'Посилання скопійовано', badUrl: 'Потрібне посилання з soundcloud.com',
    pressPlay: 'Якщо музика не пішла, натисни ▶ у плеєрі. Ми підхопимо потрібне місце.',
    joined: '{name} приєднується', left: '{name} виходить',
    a_added: '{name} додав(-ла) «{title}»', a_play: '{name}: грає', a_pause: '{name}: пауза', a_seek: '{name} перемотав(-ла)',
    a_voted: '{name} голосує за пропуск', a_unvoted: '{name} скасовує голос', a_skipped: 'Більшість проголосувала, трек пропущено', a_ended: 'Наступний трек',
    // нові написи (перекривають старі з тією ж назвою)
    loginName: "Ім'я користувача", loginPh: "наприклад: Надія", loginHint: "Від 3 до 20 символів: літери, цифри, _ . - (без пробілів). Твій цифровий ID для друзів створиться сам.", myId: "ID", copy: "Копіювати", findPh: "ID людини (8 цифр)", roomIdPh: "ID кімнати (6 цифр)", err_badLogin: "Ім'я: від 3 до 20 символів, літери, цифри, _ . - без пробілів", err_loginTaken: "Таке ім'я вже зайняте, вибери інше", err_wrongLogin: "Неправильне ім'я або пароль" },
  en: { name: 'English',
    login: "Log in", register: "Sign up", userId: "Your ID", userIdPh: "e.g. alex", idHint: "Friends see your ID and find you by it. 3–20 characters: latin letters, digits, _", password: "Password (6+ characters)", logout: "Log out", createRoom: "Create a room", roomNamePh: "Room name", create: "Create", joinRoom: "Join a room by ID", roomIdPh: "Room ID, e.g. K7P2QX", myRooms: "My rooms", findPerson: "Find a person by ID", look: "Find", friendsTitle: "My friends", noFriends: "No friends yet. Find someone by ID and add them.", addFriend: "Add", removeFriend: "Remove", joinTo: "Join room", offline: "offline", onlineNoRoom: "online, not in a room", inRoomNamed: "in room “{room}”", back: "← Home", inThisRoom: "In this room", err_badId: "ID: 3–20 characters, latin letters, digits or _", err_badName: "Please enter your name", err_badPassword: "Password must be at least 6 characters", err_idTaken: "This ID is taken, pick another one", err_wrongLogin: "Wrong ID or password", err_tooMany: "Too many attempts, wait a few minutes", err_noRoom: "No room with this ID", err_noUser: "No person with this ID", err_self: "That’s your own ID", err_server: "Something went wrong, try again",
    owner: 'host', ownerIs: 'Room host: {name}', youOwner: 'You are the host of this room',
    settings: 'What listeners can do', s_control: 'Pause and seek', s_add: 'Add tracks', s_vote: 'Vote to skip', s_skip: 'Skip right away',
    skipNow: 'Skip', noRights: 'The room host controls this', a_settings: 'The host changed room settings', a_skippedBy: '{name} skipped the track',
    tagline: 'SoundCloud music, in sync with friends.', yourName: 'Your name', namePh: 'Alex', room: 'Room', roomPh: 'e.g. party', enter: 'Join',
    roomTitle: 'Room', invite: 'Invite a friend', urlPh: 'SoundCloud track or playlist link', add: 'Add',
    tapToSync: 'Tap to turn on sound and catch up with the room', silence: 'It’s quiet here. Add a track above.',
    back15: '−15 s', fwd15: '+15 s', play: 'Play', pause: 'Pause',
    skip: 'Vote to skip', unskip: 'Take back vote', votes: 'Skip votes: {n} of {need}',
    upNext: 'Up next', queueEmpty: 'Queue is empty', addedBy: 'added by {name}', remove: 'Remove',
    friends: 'What friends are playing', here: 'here', inRoom: 'room {room}', nothing: 'not listening',
    chat: 'Room chat', chatPh: 'Say something…', online: 'Connected', reconnecting: 'Connection lost, reconnecting…',
    linkCopied: 'Link copied', badUrl: 'Please use a soundcloud.com link',
    pressPlay: 'If the music didn’t start, press ▶ in the player. We’ll jump to the right spot.',
    joined: '{name} joined', left: '{name} left',
    a_added: '{name} added “{title}”', a_play: '{name}: play', a_pause: '{name}: pause', a_seek: '{name} jumped',
    a_voted: '{name} voted to skip', a_unvoted: '{name} took back their vote', a_skipped: 'Majority voted, track skipped', a_ended: 'Next track',
    // нові написи (перекривають старі з тією ж назвою)
    loginName: "Username", loginPh: "e.g. Alex", loginHint: "3–20 characters: letters, digits, _ . - (no spaces). Your numeric ID for friends is created automatically.", myId: "ID", copy: "Copy", findPh: "Person ID (8 digits)", roomIdPh: "Room ID (6 digits)", err_badLogin: "Username: 3–20 characters, letters, digits, _ . - with no spaces", err_loginTaken: "This username is taken, pick another one", err_wrongLogin: "Wrong username or password" },
  es: { name: 'Español',
    login: "Entrar", register: "Registrarse", userId: "Tu ID", userIdPh: "p. ej.: lucia", idHint: "Tus amigos ven tu ID y te buscan con él. De 3 a 20 caracteres: letras latinas, números, _", password: "Contraseña (mín. 6 caracteres)", logout: "Salir", createRoom: "Crear una sala", roomNamePh: "Nombre de la sala", create: "Crear", joinRoom: "Entrar en una sala por ID", roomIdPh: "ID de la sala, p. ej. K7P2QX", myRooms: "Mis salas", findPerson: "Buscar a alguien por ID", look: "Buscar", friendsTitle: "Mis amigos", noFriends: "Aún no tienes amigos. Busca a alguien por ID y añádelo.", addFriend: "Añadir", removeFriend: "Quitar", joinTo: "Ir a la sala", offline: "desconectado", onlineNoRoom: "conectado, fuera de salas", inRoomNamed: "en la sala «{room}»", back: "← Inicio", inThisRoom: "En esta sala", err_badId: "ID: de 3 a 20 caracteres, letras latinas, números o _", err_badName: "Escribe tu nombre", err_badPassword: "La contraseña debe tener al menos 6 caracteres", err_idTaken: "Este ID ya está ocupado, elige otro", err_wrongLogin: "ID o contraseña incorrectos", err_tooMany: "Demasiados intentos, espera unos minutos", err_noRoom: "No hay ninguna sala con este ID", err_noUser: "No hay nadie con este ID", err_self: "Ese es tu propio ID", err_server: "Algo salió mal, inténtalo de nuevo",
    owner: 'anfitrión', ownerIs: 'Anfitrión de la sala: {name}', youOwner: 'Eres el anfitrión de esta sala',
    settings: 'Qué pueden hacer los oyentes', s_control: 'Pausar y adelantar', s_add: 'Añadir canciones', s_vote: 'Votar para saltar', s_skip: 'Saltar al instante',
    skipNow: 'Saltar', noRights: 'Esto lo controla el anfitrión', a_settings: 'El anfitrión cambió los ajustes', a_skippedBy: '{name} saltó la canción',
    tagline: 'Música de SoundCloud, sincronizada con amigos.', yourName: 'Tu nombre', namePh: 'Lucía', room: 'Sala', roomPh: 'p. ej.: party', enter: 'Entrar',
    roomTitle: 'Sala', invite: 'Invitar a un amigo', urlPh: 'Enlace de canción o playlist de SoundCloud', add: 'Añadir',
    tapToSync: 'Toca para activar el sonido y sincronizarte con la sala', silence: 'Aquí hay silencio. Añade una canción arriba.',
    back15: '−15 s', fwd15: '+15 s', play: 'Reproducir', pause: 'Pausa',
    skip: 'Votar para saltar', unskip: 'Retirar voto', votes: 'Votos para saltar: {n} de {need}',
    upNext: 'A continuación', queueEmpty: 'La cola está vacía', addedBy: 'añadida por {name}', remove: 'Quitar',
    friends: 'Qué escuchan tus amigos', here: 'aquí', inRoom: 'sala {room}', nothing: 'no escucha nada',
    chat: 'Chat de la sala', chatPh: 'Escribe algo…', online: 'Conectado', reconnecting: 'Conexión perdida, reconectando…',
    linkCopied: 'Enlace copiado', badUrl: 'Usa un enlace de soundcloud.com',
    pressPlay: 'Si la música no empezó, pulsa ▶ en el reproductor. Iremos al momento correcto.',
    joined: '{name} se ha unido', left: '{name} se ha ido',
    a_added: '{name} añadió «{title}»', a_play: '{name}: reproducir', a_pause: '{name}: pausa', a_seek: '{name} adelantó/retrocedió',
    a_voted: '{name} votó para saltar', a_unvoted: '{name} retiró su voto', a_skipped: 'La mayoría votó, canción saltada', a_ended: 'Siguiente canción',
    // нові написи (перекривають старі з тією ж назвою)
    loginName: "Nombre de usuario", loginPh: "p. ej.: Lucía", loginHint: "De 3 a 20 caracteres: letras, números, _ . - (sin espacios). Tu ID numérico para amigos se crea solo.", myId: "ID", copy: "Copiar", findPh: "ID de la persona (8 cifras)", roomIdPh: "ID de la sala (6 cifras)", err_badLogin: "Nombre: de 3 a 20 caracteres, letras, números, _ . - sin espacios", err_loginTaken: "Este nombre ya está ocupado, elige otro", err_wrongLogin: "Nombre o contraseña incorrectos" },
  zh: { name: '中文',
    login: "登录", register: "注册", userId: "你的 ID", userIdPh: "例如：xiaoming", idHint: "朋友能看到你的 ID，并用它找到你。3–20 个字符：拉丁字母、数字或 _", password: "密码（至少 6 位）", logout: "退出", createRoom: "创建房间", roomNamePh: "房间名称", create: "创建", joinRoom: "通过 ID 进入房间", roomIdPh: "房间 ID，例如 K7P2QX", myRooms: "我的房间", findPerson: "通过 ID 找人", look: "查找", friendsTitle: "我的朋友", noFriends: "还没有朋友。通过 ID 找到朋友并添加。", addFriend: "添加", removeFriend: "移除", joinTo: "进入房间", offline: "离线", onlineNoRoom: "在线，不在房间里", inRoomNamed: "在房间「{room}」", back: "← 首页", inThisRoom: "房间里的人", err_badId: "ID：3–20 个字符，拉丁字母、数字或 _", err_badName: "请输入你的名字", err_badPassword: "密码至少 6 位", err_idTaken: "这个 ID 已被占用，请换一个", err_wrongLogin: "ID 或密码错误", err_tooMany: "尝试次数过多，请等几分钟", err_noRoom: "没有这个 ID 的房间", err_noUser: "没有这个 ID 的用户", err_self: "这是你自己的 ID", err_server: "出了点问题，请重试",
    owner: '房主', ownerIs: '房主：{name}', youOwner: '你是这个房间的房主',
    settings: '听众可以做什么', s_control: '暂停和调整进度', s_add: '添加歌曲', s_vote: '投票跳过', s_skip: '直接跳过',
    skipNow: '跳过', noRights: '由房主控制', a_settings: '房主修改了房间设置', a_skippedBy: '{name} 跳过了这首歌',
    tagline: '和朋友同步收听 SoundCloud 音乐。', yourName: '你的名字', namePh: '小明', room: '房间', roomPh: '例如：party', enter: '进入',
    roomTitle: '房间', invite: '邀请朋友', urlPh: 'SoundCloud 歌曲或歌单链接', add: '添加',
    tapToSync: '点击这里开启声音并同步房间音乐', silence: '这里还很安静。请在上方添加歌曲。',
    back15: '−15 秒', fwd15: '+15 秒', play: '播放', pause: '暂停',
    skip: '投票跳过', unskip: '撤回投票', votes: '跳过票数：{n} / {need}',
    upNext: '接下来播放', queueEmpty: '队列为空', addedBy: '由 {name} 添加', remove: '移除',
    friends: '朋友们在听什么', here: '在这里', inRoom: '房间 {room}', nothing: '没有在听',
    chat: '房间聊天', chatPh: '说点什么…', online: '已连接', reconnecting: '连接断开，正在重连…',
    linkCopied: '链接已复制', badUrl: '请使用 soundcloud.com 的链接',
    pressPlay: '如果音乐没有开始，请点击播放器里的 ▶，我们会跳到正确的位置。',
    joined: '{name} 加入了', left: '{name} 离开了',
    a_added: '{name} 添加了《{title}》', a_play: '{name}：播放', a_pause: '{name}：暂停', a_seek: '{name} 调整了进度',
    a_voted: '{name} 投票跳过', a_unvoted: '{name} 撤回了投票', a_skipped: '多数人投票，已跳过', a_ended: '下一首',
    // нові написи (перекривають старі з тією ж назвою)
    loginName: "用户名", loginPh: "例如：小明", loginHint: "3–20 个字符：字母、数字、_ . -（不能有空格）。用于加好友的数字 ID 会自动生成。", myId: "ID", copy: "复制", findPh: "用户 ID（8 位数字）", roomIdPh: "房间 ID（6 位数字）", err_badLogin: "用户名：3–20 个字符，字母、数字、_ . -，不能有空格", err_loginTaken: "这个用户名已被占用，请换一个", err_wrongLogin: "用户名或密码错误" },
};
let LANG = localStorage.getItem('lt-lang') ||
  (Object.keys(I18N).find(l => (navigator.language || '').toLowerCase().startsWith(l)) || 'uk');
function t(key, vars = {}) {
  const s = (I18N[LANG] && I18N[LANG][key]) || I18N.uk[key] || key;
  return s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
}
function applyI18n() {
  document.documentElement.lang = LANG === 'zh' ? 'zh-CN' : LANG;
  document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
}
