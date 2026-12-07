# Исследование: Telegram, MAX, WhatsApp, VK — вход, уведомления, ссылки

> Отчёт фонового исследования от 7 декабря 2026 года. Сведения с пометкой «ориентир» и «низкая уверенность» нужно подтвердить у перевозчика. Краткая выжимка — в docs/FACTS.md.

## Кратко

Отчёт от 07.12.2026. Основан на официальной документации (core.telegram.org, dev.max.ru, help.max.ru, developers.facebook.com, faq.whatsapp.com, id.vk.ru, vk.ru), прямых сетевых проверках из песочницы и — только для статуса блокировок — на СМИ. Всё, что подтвердить не удалось, вынесено в open_questions.

1. Telegram. Вход через бота и уведомления полностью реализуемы и бесплатны. Приложение открывает `https://t.me/<bot>?start=<nonce>` (параметр до 64 символов A-Z a-z 0-9 _ -), бот получает `/start <nonce>`, показывает reply-кнопку `request_contact` (только личные чаты), получает `message.contact` и сверяет `contact.user_id` с `from.id`; тот же `chat_id` дальше используется для `sendMessage`. Актуальная версия — Bot API 10.5 (22.11.2026). Для нашего масштаба достаточно long polling (`getUpdates`), публичный вебхук не нужен. Новое в 2026 г.: «Log In With Telegram» переведён на OpenID Connect (oauth.telegram.org; scope `phone` отдаёт `phone_number` и `phone_number_verified` в id_token), старый iframe-виджет в архиве. Главный риск — доступность: Telegram в России с 10.02.2026 официально замедляется и без VPN работает нестабильно, а `api.telegram.org` с российских хостингов, по сообщениям разработчиков (март–ноябрь 2026), недоступен без прокси. Сервер нужно держать вне РФ (например, в Казахстане) или иметь зарубежный релей.

2. MAX. Технически API похож: deep link `https://max.ru/<ник>?start=<payload>` (до 128 символов) → событие `bot_started` с `payload`; inline-кнопка `request_contact`; контакт приходит с проверяемым `hash = HMAC-SHA256(access_token, vcf_info)`; отправка `POST https://platform-api2.max.ru/messages?user_id=…`. Но есть три блокирующих обстоятельства: (а) бота может создать только юрлицо, ИП или самозанятый — резидент РФ с верификацией через Госуслуги или банковский ID; казахстанская компания и физлицо не могут; (б) п. 1.5 Требований к приложениям запрещает использовать API для авторизационных, транзакционных, сервисных и массовых сообщений без договора с MAX, а страница про диплинки прямо говорит: «отправлять авторизационные сообщения через диплинки запрещено»; (в) в продакшене допустим только Webhook (HTTPS, порт 443, доверенный сертификат), а API-хост отдаёт сертификат УЦ Минцифры. Кроме того: модерация бота до 48 часов в рабочие дни, ник бота назначается автоматически (`id<ИНН>_bot`), MAX удалён из App Store (начало июня 2026) и Google Play (16.07.2026). Вывод: вход и уведомления через MAX делать опцией за флагом и включать только при наличии российского ИП/ООО/самозанятого и письменного ответа поддержки MAX о допустимости сценария.

3. WhatsApp. Бесплатного «входа через WhatsApp» нет; официальный путь — платные authentication-шаблоны Cloud API (с 01.10.2026: Казахстан $0,018, Россия $0,04 за доставленное сообщение) плюс онбординг в Meta. В России WhatsApp заблокирован (домены исключены из НСДИ 11–12.02.2026). Оставляем только кнопку `https://wa.me/<номер>?text=<текст>`.

4. VK. Ссылки на диалог: `vk.me/<сообщество>`, `vk.me/club<ID>`, `vk.me/id<ID>`. VK ID отдаёт телефон только по scope `phone` после верификации бизнес-профиля — для маленького приложения избыточно. Ссылки на чат в MAX по номеру телефона нет.

5. Рекомендация. Вход по телефону и имени остаётся основным. «Войти через Telegram» реализовать сразу: одноразовый nonce в deep link, привязка к сессии устройства-инициатора, срок жизни 10 минут, однократное использование, проверка `contact.user_id === from.id`. MAX спроектировать тем же интерфейсом канала, но включить позже. WhatsApp и VK — только кнопки связи. Уведомления в мессенджерах — дубль внутренних уведомлений приложения, а не единственный канал.

## Рекомендации

- Общая схема. Вход по телефону и имени остаётся основным и работает всегда; он не подтверждает владение номером, поэтому хранить отдельный признак `phone_verified_via` (`telegram` | `max` | null) и не выдавать привилегированные роли только по факту входа: роли водителя и диспетчера назначаются диспетчером на конкретный номер, для диспетчера нужен дополнительный фактор (пароль или PIN). Мессенджер-вход подавать как «подтвердить номер и получать уведомления». Оба мессенджера реализовать за одним интерфейсом канала (создать ссылку, принять событие старта, запросить контакт, проверить контакт, отправить сообщение), чтобы MAX можно было включить позже флагом.
- Поток «Войти через Telegram» (бот + deep link), точные вызовы.
(1) Клиент: `POST /api/auth/messenger/start {channel:'telegram'}`. Сервер создаёт `nonce = randomBytes(16).toString('hex')` (32 символа, 128 бит; проходит и в Telegram — до 64 символов A-Z a-z 0-9 _ -, и в MAX — до 128), хранит только SHA-256 от него, срок жизни 10 минут; создаёт `clientSecret` (32 случайных байта, выдаётся только устройству-инициатору) и двузначный код сверки. Ответ: `{requestId, clientSecret, code, link:'https://t.me/<bot_username>?start=<nonce>', appLink:'tg://resolve?domain=<bot_username>&start=<nonce>', expiresAt}`.
(2) Клиент открывает `link` во внешнем приложении (не внутри WebView), на десктопе показывает QR с той же ссылкой, и ждёт результата по SSE. При возврате в приложение (`visibilitychange`) дополнительно опрашивает статус, потому что в фоне SSE рвётся; `requestId` и `clientSecret` хранит в `sessionStorage`, чтобы пережить перезагрузку PWA.
(3) Сервер читает обновления: `GET https://api.telegram.org/bot<token>/getUpdates?timeout=30&offset=<последний update_id + 1>&allowed_updates=["message","my_chat_member"]` — строго один процесс на токен.
(4) Пришло `message.text` вида `/start <nonce>` при `message.chat.type == 'private'`: найти заявку по хешу nonce (статус pending, срок не истёк), записать `messenger_user_id = message.from.id`, статус opened, и вызвать `POST https://api.telegram.org/bot<token>/sendMessage` с телом `{"chat_id": <message.chat.id>, "text": "Вход в приложение «<Название>». Код на экране приложения: 47.\n\nНажмите «Подтвердить мой номер». Если вы не начинали вход — ничего не нажимайте.", "reply_markup": {"keyboard": [[{"text": "Подтвердить мой номер", "request_contact": true}]], "resize_keyboard": true, "one_time_keyboard": true}}`.
(5) Пришло `message.contact`: проверить, что чат личный; что `message.contact.user_id === message.from.id`; что для этого `from.id` есть заявка в статусе opened в пределах срока. Нормализовать `contact.phone_number` до E.164 (`+7XXXXXXXXXX`; у России и Казахстана общий код +7 — страну по коду не определять). Перевести заявку в confirmed, сохранить связь «телефон — Telegram user_id — chat_id». Отправить `sendMessage` с `"reply_markup": {"remove_keyboard": true}` и текстом подтверждения, затем вторым сообщением — кнопку `{"inline_keyboard": [[{"text": "Открыть приложение", "url": "https://<наш-домен>/"}]]}`.
(6) Сервер шлёт SSE-событие ожидающему клиенту; клиент вызывает `POST /api/auth/messenger/complete {requestId, clientSecret}`; сервер проверяет статус confirmed, срок и секрет, выдаёт сессию и переводит заявку в consumed.
(7) Имя берётся из формы приложения (можно предзаполнить `from.first_name`).
- Проверки безопасности для потока входа.
- Привязка nonce: сессию получает только устройство, создавшее заявку (по `clientSecret`); знание одной ссылки ничего не даёт.
- Срок и однократность: 10 минут; статусы pending → opened → confirmed → consumed, любой повтор отклоняется; в базе хранить хеши nonce и секрета, а не сами значения.
- Защита от повторов: обновления Telegram и вебхуки MAX могут прийти повторно (MAX делает до 10 повторов) — обрабатывать идемпотентно по `update_id` и по `message.body.mid`.
- Фишинг типа «злоумышленник присылает жертве свою ссылку входа»: бот до запроса контакта называет приложение и показывает код сверки, который должен совпасть с кодом на экране устройства; текст прямо говорит «если вы не начинали вход — ничего не нажимайте». При желании усилить — попросить выбрать правильный код из трёх inline-кнопок до показа кнопки контакта.
- Подмена контакта: в Telegram отклонять контакт, если `contact.user_id` отсутствует или не равен `from.id`; в MAX отклонять контакт без `hash` или с несовпавшим HMAC (сравнивать через `crypto.timingSafeEqual`) и при несовпадении `max_info.user_id` с отправителем.
- В payload ссылки — только случайный идентификатор, никаких телефонов и имён.
- Вебхуки: проверять `X-Telegram-Bot-Api-Secret-Token` и `X-Max-Bot-Api-Secret`, отвечать 200 сразу, обработку вести асинхронно.
- Токены ботов держать только на сервере: токен MAX одновременно является ключом HMAC для проверки контактов, а токен Telegram — ключом для `initData`.
- Свои лимиты: не более 5 заявок на вход с одного IP за 10 минут, не более 3 незавершённых на устройство, не более 5 попыток в час на один аккаунт мессенджера; истёкшие заявки удалять.
- Сессия, выданная через мессенджер, даёт ровно те права, что закреплены за номером в базе.
- Сбои и короткие тексты интерфейса.
- Кнопка: «Войти через Telegram». Подпись: «Откроется Telegram. Нажмите «Запустить», затем «Подтвердить мой номер».»
- Экран ожидания: «Ждём подтверждения в Telegram. Код для сверки: 47. Ссылка действует 10 минут.» Кнопки: «Открыть Telegram ещё раз», «Войти по номеру телефона».
- Пользователь не нажал Start или не вернулся: по истечении срока — «Не получилось подтвердить через Telegram. Попробуйте ещё раз или войдите по номеру телефона и имени.»
- Telegram не открывается (актуально для России): «Если Telegram не открывается, войдите по номеру телефона — это так же быстро.»
- Бот, ссылка устарела: «Ссылка для входа устарела. Вернитесь в приложение и нажмите «Войти через Telegram» ещё раз.»
- Бот, `/start` без параметра: «Это бот перевозчика «<Название>». Чтобы войти, откройте приложение и нажмите «Войти через Telegram».» плюс кнопка-ссылка «Открыть приложение».
- Бот, прислан чужой или пересланный контакт: «Это не ваш контакт. Нажмите кнопку «Подтвердить мой номер» — так Telegram отправит именно ваш номер.»
- Кнопки контакта не видно (настольный или веб-клиент): через 30–60 секунд без ответа бот пишет «Не видите кнопку? Откройте этот чат в Telegram на телефоне или войдите в приложении по номеру телефона.»
- Бот, успех: «Готово! Номер +7 *** ***-12-34 подтверждён. Вернитесь в приложение — вход завершится сам. Сюда будут приходить уведомления о ваших поездках.»
- Бот заблокирован (403 или `my_chat_member` со статусом `kicked`): в приложении — «Уведомления в Telegram отключены: вы остановили бота. Откройте бота и нажмите «Запустить», чтобы включить их снова.»
- Для MAX те же тексты с заменой названия; кнопки «Начать» и «Поделиться контактом».
- Уведомления через Telegram. Вызов: `POST https://api.telegram.org/bot<token>/sendMessage` с `chat_id`, `text`, `parse_mode: "HTML"` и при необходимости `reply_markup` с кнопкой-ссылкой, например `{"inline_keyboard": [[{"text": "Открыть поездку", "url": "https://<наш-домен>/trip/<id>"}]]}`. Все подставляемые значения экранировать (`<`, `>`, `&`). Шаблоны держать короче 4000 символов, чтобы один текст подходил и для MAX. Очередь в SQLite (таблица исходящих с числом попыток и временем следующей попытки): не чаще одного сообщения в секунду в один чат и не более 20–25 в секунду всего; при 429 ждать `parameters.retry_after`; при 403 пометить канал отключённым и больше не слать; при сетевых ошибках — экспоненциальная задержка. Слушать `my_chat_member`, чтобы включать и выключать канал. Уведомление в мессенджере — дубль: основное уведомление всегда показывается в самом приложении (SSE), потому что Telegram в России может быть недоступен.
- OIDC «Log In With Telegram» — вторая очередь, а не замена. Плюсы: не нужна кнопка контакта (снимает проблему настольных клиентов), подтверждённый номер приходит в `id_token` (`phone_number`, `phone_number_verified`), scope `telegram:bot_access` сразу разрешает боту писать пользователю. Минусы: поток через popup или редирект неудобен в Capacitor WebView и в установленной PWA; браузер пользователя должен открыть oauth.telegram.org; поток новый. Если делать: Authorization Code + PKCE, `GET https://oauth.telegram.org/auth?client_id=<BOT_ID>&redirect_uri=<uri>&response_type=code&scope=openid%20profile%20phone%20telegram:bot_access&state=<state>&code_challenge=<challenge>&code_challenge_method=S256`, затем `POST https://oauth.telegram.org/token`, проверка подписи `id_token` по `https://oauth.telegram.org/.well-known/jwks.json`, проверка `iss`, `aud`, `exp`, `state`. Имеет смысл в первую очередь для веб-панели диспетчера.
- MAX — включать только при выполнении условий. Условия: (а) у перевозчика есть российское ООО, ИП или самозанятый для верификации на business.max.ru; (б) получен письменный ответ поддержки (`partner_support@max.ru` или бот `https://max.ru/business_support_bot`) на вопрос: «Разрешено ли боту перевозчика без отдельного договора принимать диплинк с одноразовым идентификатором сессии и запрашивать контакт кнопкой request_contact для привязки аккаунта в нашем приложении, а также отправлять запустившему бота пользователю уведомления о его бронировании? Подпадает ли это под п. 1.5 Требований?»; (в) заложено до 48 рабочих часов на модерацию. Технический поток: ссылка `https://max.ru/id<ИНН>_bot?start=<nonce>` → вебхук с `update_type: "bot_started"` и `payload` → `POST https://platform-api2.max.ru/messages?user_id=<user.user_id>` с заголовком `Authorization: <token>` и телом `{"text": "Вход в приложение «<Название>». Код на экране: 47. Нажмите «Поделиться контактом».", "attachments": [{"type": "inline_keyboard", "payload": {"buttons": [[{"type": "request_contact", "text": "Поделиться контактом"}]]}}]}` → вебхук `message_created` с вложением `contact` → проверка `hash` и отправителя, разбор `TEL` из vCard → подтверждение заявки. Подписка: `POST https://platform-api2.max.ru/subscriptions` с `{"url": "https://<наш-домен>/max/webhook", "update_types": ["bot_started", "bot_stopped", "message_created", "message_callback"], "secret": "<5–256 символов>"}`. Уведомления: `POST /messages?user_id=…` с `{"text": …, "format": "html", "notify": true}` и кнопкой `{"type": "link", "text": "Открыть поездку", "url": …}`; не более двух сообщений в секунду в диалог; при 403 и при `bot_stopped` отключать канал, при `bot_started` включать.
- Кнопки связи и «поделиться» (без API).
- WhatsApp: `https://wa.me/7XXXXXXXXXX?text=<encodeURIComponent(текст)>` — номер без «+», пробелов и скобок.
- Telegram: `https://t.me/<username>` или `https://t.me/+7XXXXXXXXXX`.
- VK: `https://vk.me/<короткое_имя_сообщества>` (при желании `?ref=app`) или `https://vk.me/id<ID>` для личной страницы.
- MAX: ссылки по номеру нет; использовать ссылку профиля диспетчера, скопированную в приложении MAX (QR-код профиля → «Поделиться»), либо ссылку на бота.
- «Поделиться поездкой»: по нажатию `navigator.share({title, text, url})`; запасные варианты — `https://wa.me/?text=<текст>`, `https://t.me/share?url=<url>&text=<текст>`, `https://max.ru/:share?text=<текст>`; в APK — плагин `@capacitor/share`.
- Рядом с кнопками WhatsApp и Telegram для пассажиров из России уместна пометка, что в России они могут не открываться.
- Хостинг и сеть. Сервер размещать вне России (логично — в Казахстане): так доступен `api.telegram.org`. Перед выбором площадки проверить с неё `curl https://api.telegram.org` и TLS-соединение с `platform-api2.max.ru`. Для MAX доверять корневому сертификату Минцифры только в HTTP-клиенте MAX (отдельный агент с параметром `ca`), а не глобально через `NODE_EXTRA_CA_CERTS`, чтобы государственный УЦ не стал доверенным для остальных соединений процесса; отпечаток сертификата сверить по официальному источнику. Для вебхука MAX нужен HTTPS на порту 443 с сертификатом публичного УЦ и полной цепочкой; для Telegram при long polling входящих портов не требуется. TLS-проверку нигде не отключать.
- Подводные камни.
- Номер в Telegram или MAX — это номер аккаунта мессенджера; он может отличаться от номера, который пассажир назвал диспетчеру. Нужна ручная склейка профилей диспетчером.
- Привязка устаревает (смена номера, удаление аккаунта): хранить дату подтверждения и переподтверждать при следующем входе через мессенджер.
- В Telegram кнопка Start появляется при каждом переходе по ссылке с параметром; в MAX при уже запущенном боте событие `bot_started` приходит сразу, без нажатия.
- Параметр `start` в Telegram ограничен 64 символами, в MAX — 128; единый hex-nonce из 32 символов подходит обоим.
- Нельзя запускать два процесса `getUpdates` с одним токеном (разработка и продакшен) — будет 409; для разработки завести отдельного бота.
- Long polling в MAX годится только для разработки; в продакшене обязателен вебхук, а после 8 часов недоступности сервера подписка снимается — при старте сервера проверять `GET /subscriptions` и переподписываться.
- Ник бота MAX нельзя выбрать (`id<ИНН>_bot`), он раскрывает ИНН; пользователю показывать кнопку, а не просить искать бота.
- MAX на iPhone заново установить нельзя, сообщалось о проблемах с push: уведомления в MAX для iPhone ненадёжны.
- Не рассылать через ботов ничего рекламного: в MAX это прямой запрет и риск блокировки профиля, в Telegram — риск жалоб и блокировок.
- Если когда-нибудь появятся одноразовые ссылки входа на наш сайт, не погашать их по GET: мессенджеры загружают ссылки для предпросмотра.
- WhatsApp и VK ID не окупают затрат на подключение при таком масштабе.
- Проверка перед релизом. (1) Вход через Telegram на Android (APK), iPhone (PWA) и десктопе по QR; повторный вход; вход при уже запущенном боте. (2) Кнопка контакта в Telegram Desktop, macOS и Web — зафиксировать фактическое поведение. (3) Чужой и пересланный контакт отклоняются. (4) Просроченная и повторно использованная ссылка отклоняются; заявку, открытую на одном устройстве, нельзя завершить с другого. (5) Блокировка и разблокировка бота меняют статус канала. (6) Имитация 429 и 403 в очереди уведомлений. (7) С сервера доступны `api.telegram.org` и, если включён MAX, `platform-api2.max.ru` с корнем Минцифры. (8) Для MAX: совпадение `hash` на реальном контакте (уточнить порядок аргументов HMAC и кодировку), работа у пользователя с казахстанским номером.

## Факты

### 1. A1. Telegram Bot API: версия и протокол

На 07.12.2026 актуальна версия Bot API 10.5 от 22 ноября 2026 (до неё: 10.4 — 9 ноября 2026, 10.3 — 24 августа 2026, 10.2 — 14 июля 2026). Запросы идут на `https://api.telegram.org/bot<token>/METHOD_NAME` (GET или POST; query, form-data или JSON). Ответ — JSON с `ok` и `result`; при ошибке `error_code`, `description`, опционально `parameters` (`retry_after`, `migrate_to_chat_id`). В 10.5 добавлены `setMySettings`, `getMe` возвращает `BotFullInfo`; владелец бота может пригласить до 10 пользователей ссылкой `https://t.me/botinvite/<bot_username>`, после чего бот может им писать.

*Уверенность: высокая.* Changelog в начале официальной страницы: «November 22, 2026 — Bot API 10.5». Страница прочитана 07.12.2026.

Источники: <https://core.telegram.org/bots/api>

### 2. A2. Telegram: long polling (getUpdates) или webhook

Способы взаимоисключающие. `getUpdates`: параметры `offset`, `limit` (1–100), `timeout` (секунды long polling), `allowed_updates`; при установленном вебхуке не работает (409 `Conflict: can't use getUpdates method while webhook is active; use deleteWebhook to delete the webhook first`); второй параллельный экземпляр получает 409 `Conflict: terminated by other getUpdates request; make sure that only one bot instance is running`. `setWebhook`: `url`, `certificate`, `ip_address`, `max_connections` (1–100, по умолчанию 40), `allowed_updates`, `drop_pending_updates`, `secret_token` (1–256 символов A-Z a-z 0-9 _ -, приходит в заголовке `X-Telegram-Bot-Api-Secret-Token`); порты только 443, 80, 88, 8443; только IPv4; запросы приходят из подсетей 149.154.160.0/20 и 91.108.4.0/22. Непрочитанные обновления хранятся не дольше 24 часов. По умолчанию приходят все типы обновлений, кроме `chat_member`, `message_reaction`, `message_reaction_count` (то есть `my_chat_member` приходит). Для сотен пользователей long polling достаточен и проще: не нужен публичный HTTPS-адрес, сервер делает только исходящие запросы.

*Уверенность: высокая.* «There are two mutually exclusive ways of receiving updates for your bot… they will not be kept longer than 24 hours». Тексты ошибок 409 взяты из исходного кода официального сервера Bot API (tdlib/telegram-bot-api, Client.cpp).

Источники: <https://core.telegram.org/bots/api#getting-updates> · <https://core.telegram.org/bots/webhooks> · <https://github.com/tdlib/telegram-bot-api/blob/master/telegram-bot-api/Client.cpp>

### 3. A3. Telegram: deep links

Формат: `https://t.me/<bot_username>?start=<parameter>`. «A-Z, a-z, 0-9, _ and - are allowed… The parameter can be up to 64 characters long», рекомендуется base64url. Бот получает обычное сообщение с текстом `/start <parameter>`. Для установленного клиента работает `tg://resolve?domain=<bot_username>&start=<parameter>`. Если параметр задан, клиент показывает кнопку Start, даже если пользователь уже запускал бота (повторный вход тоже требует одного нажатия). Документация прямо называет сценарий передачи «an authentication token to connect the user's Telegram account to their account on another platform». Смежные форматы: Mini App — `https://t.me/<bot_username>?startapp=<param>` и `https://t.me/<bot_username>/<appname>?startapp=<param>`; «поделиться» — `https://t.me/share?url=<url>&text=<text>`; чат по номеру — `https://t.me/+<phone_number>?text=<draft_text>` и `tg://resolve?phone=<phone_number>`.

*Уверенность: высокая.* Раздел Deep Linking страницы Bot Features и справочник ссылок: «Start parameter, up to 64 base64url characters: … the text input bar should be replaced with a Start button (even if the user has already started the bot)».

Источники: <https://core.telegram.org/bots/features#deep-linking> · <https://core.telegram.org/api/links>

### 4. A4. Telegram: запрос номера (request_contact) и проверка владельца

Номер запрашивается кнопкой обычной (reply) клавиатуры: `KeyboardButton {text, request_contact: true}` — «If True, the user's phone number will be sent as a contact when the button is pressed. Available in private chats only». Это не inline-кнопка: передаётся в `reply_markup` как `ReplyKeyboardMarkup {keyboard, resize_keyboard, one_time_keyboard, is_persistent, input_field_placeholder}`, убирается через `ReplyKeyboardRemove {remove_keyboard: true}`. Бот получает `Message` с полем `contact`: `phone_number`, `first_name`, `last_name?`, `user_id?` («Contact's user identifier in Telegram», до 52 значащих бит), `vcard?`. Принадлежность номера отправителю проверяется равенством `message.contact.user_id === message.from.id`: поле документировано, само правило сравнения дословно в документации не сформулировано — это общепринятая проверка (контакт, отправленный через «скрепку» или пересланный, имеет другой `user_id` либо не имеет его). Формат `phone_number` (с «+» или без) документация не оговаривает — номер нужно нормализовать.

*Уверенность: высокая.* Описания объектов KeyboardButton, ReplyKeyboardMarkup, Contact на официальной странице Bot API.

Источники: <https://core.telegram.org/bots/api#keyboardbutton> · <https://core.telegram.org/bots/api#contact>

### 5. A5. Telegram: request_contact в Desktop/macOS/Web

Поведение кнопки `request_contact` в настольных и веб-клиентах в официальной документации не описано, и подтвердить его работу я не смог. В баг-трекере Telegram есть старые отчёты о неработающей кнопке в веб-версиях: один помечен исправленным в Web A v10.0.25 (декабрь 2023), по другому в 2022 г. сообщали о повторе. Нужен обход: подсказка открыть чат на телефоне и запасной вход по номеру и имени.

*Уверенность: низкая.* Результаты поиска по bugs.telegram.org; собственной проверки на клиентах не было.

Источники: <https://bugs.telegram.org/c/17747> · <https://bugs.telegram.org/c/11527>

### 6. A6. Telegram: «Log In With Telegram» (OpenID Connect) и старый виджет

Официальная страница теперь описывает библиотеку Telegram Login и новый поток OpenID Connect; документация старого iframe-виджета перенесена в архив (`/widgets/login-legacy`). Старый виджет телефон не отдаёт (поля `id, first_name, last_name, username, photo_url, auth_date, hash`; проверка: `hex(HMAC_SHA256(data_check_string, SHA256(bot_token))) == hash`). OIDC: discovery `https://oauth.telegram.org/.well-known/openid-configuration`; авторизация `https://oauth.telegram.org/auth` (`client_id` = ID бота, `redirect_uri`, `response_type=code`, `scope`, `state`, `code_challenge`, `code_challenge_method=S256`); токен `POST https://oauth.telegram.org/token` (`grant_type=authorization_code`, `code`, `redirect_uri`, `client_id`, `code_verifier`; client_secret_basic или client_secret_post); ключи `https://oauth.telegram.org/.well-known/jwks.json`. UserInfo-эндпоинта нет, данные лежат в `id_token` (JWT): `iss, aud, sub, iat, exp, id, name, preferred_username, picture, phone_number, phone_number_verified`. Scope: `openid` (обязателен), `profile`, `phone` («User's verified phone number. Requires user consent»), `telegram:bot_access` («Allows your bot to send direct messages to the user after login»). Client ID и Client Secret выдаются в @BotFather (раздел Login Widget, список Allowed URLs). JS-библиотека `Telegram.Login.init(options, callback)` работает через popup и ломается при заголовке `Cross-Origin-Opener-Policy: same-origin`. Есть нативные SDK: `github.com/TelegramMessenger/telegram-login-android` и `telegram-login-ios`. Итог: вход с подтверждённым номером возможен и без диалога с ботом, но браузер пользователя должен открыть oauth.telegram.org.

*Уверенность: высокая.* Страница: «This document describes the Telegram Login library and the new OpenID Connect login flow. The legacy iframe-based JavaScript widget documentation is archived». Discovery-документ получен напрямую 07.12.2026: issuer `https://oauth.telegram.org`; scopes_supported: openid, phone, profile, telegram:bot_access, ton:wallet; PKCE plain и S256.

Источники: <https://core.telegram.org/widgets/login> · <https://core.telegram.org/widgets/login-legacy> · <https://oauth.telegram.org/.well-known/openid-configuration>

### 7. A7. Telegram Mini Apps: initData, requestContact, запуск

Подключение: `https://telegram.org/js/telegram-web-app.js`. Проверка `initData` на сервере: `secret_key = HMAC_SHA256(key="WebAppData", msg=<bot_token>)`; `hex(HMAC_SHA256(key=secret_key, msg=data_check_string)) == hash`, где `data_check_string` — все поля кроме `hash` в виде `key=<value>`, отсортированные по алфавиту и соединённые символом перевода строки; дополнительно проверять свежесть `auth_date`. Для третьих сторон есть проверка Ed25519-подписи (поле `signature`). Телефона в `initData` нет. `WebApp.requestContact([callback])` (Bot API 6.9+) показывает нативное окно запроса номера; callback получает только boolean, событие `contactRequested` — статус `sent` («user shared their phone number with the bot») или `cancelled`; каким именно сообщением номер попадает боту, страница не описывает. `WebApp.requestWriteAccess([callback])` запрашивает право писать пользователю. Запуск Mini App: кнопка `web_app` в reply-клавиатуре, inline-кнопка `web_app` (только в личном чате с ботом), кнопка меню (`setChatMenuButton`), ссылки `?startapp=`. С Bot API 10.2 методы Mini App нельзя вызывать со страниц другого origin.

*Уверенность: высокая.* Разделы «Validating data received via the Mini App», «Initializing Mini Apps», таблица событий на официальной странице.

Источники: <https://core.telegram.org/bots/webapps>

### 8. A8. Telegram: лимиты отправки

Официальный FAQ: в один чат — не чаще одного сообщения в секунду (короткие всплески допускаются, затем 429); в группу — не более 20 сообщений в минуту; массовая рассылка — не более примерно 30 сообщений в секунду суммарно. При превышении — 429 `Too Many Requests: retry after N` и `parameters.retry_after`. Платные рассылки (до 1000 сообщений в секунду, 0,1 Star за сообщение сверх 30 в секунду) нам не нужны; условия их включения на двух официальных страницах расходятся (FAQ: 100 000 Stars и 100 000 MAU; страница Bot API: 10 000 Stars). Для сотен пользователей бесплатных лимитов хватает с большим запасом.

*Уверенность: высокая.* «In a single chat, avoid sending more than one message per second… bots are not able to broadcast more than about 30 messages per second».

Источники: <https://core.telegram.org/bots/faq#my-bot-is-hitting-limits-how-do-i-avoid-this> · <https://core.telegram.org/bots/api#paid-broadcasts>

### 9. A9. Telegram: форматирование сообщений

`sendMessage`: `chat_id`, `text` (1–4096 символов после разбора разметки), `parse_mode` (`HTML`, `MarkdownV2`, устаревший `Markdown`), `entities`, `link_preview_options`, `disable_notification`, `protect_content`, `reply_markup`. HTML-теги: `<b>/<strong>`, `<i>/<em>`, `<u>/<ins>`, `<s>/<strike>/<del>`, `<tg-spoiler>`, `<a href>`, `<code>`, `<pre>`, `<blockquote>`, `<tg-emoji>`, `<tg-time>`; экранировать нужно `<`, `>`, `&` (поддерживаются только `&lt; &gt; &amp; &quot;`). В `MarkdownV2` надо экранировать `_ * [ ] ( ) ~ ` > # + - = | { } . !` — для шаблонов уведомлений с датами, временем и номерами практичнее HTML. Перед открытием ссылки из текста клиент показывает подтверждение «Open this link?» с полным URL.

*Уверенность: высокая.* Разделы sendMessage и Formatting options официальной страницы.

Источники: <https://core.telegram.org/bots/api#sendmessage> · <https://core.telegram.org/bots/api#formatting-options>

### 10. A10. Telegram: кнопки, открывающие приложение или сайт

`InlineKeyboardButton`: `url` — «HTTP or tg:// URL» (собственные схемы вида `myapp://` не предусмотрены, значит наше приложение открывается https-ссылкой на свой домен); `web_app {url}` — открывает HTTPS-страницу как Mini App внутри Telegram, «Available only in private chats between a user and the bot»; `login_url {url, forward_text, bot_username, request_write_access}` — открывает сайт с автоматической передачей данных Telegram-пользователя (без телефона; домен должен быть привязан к боту, `hash` нужно проверять); `callback_data` (1–64 байта); `copy_text` (1–256 символов). Параметр `reply_markup` принимает один объект, поэтому нельзя в одном сообщении убрать reply-клавиатуру и приложить inline-кнопки — нужны два сообщения.

*Уверенность: высокая.* Описания InlineKeyboardButton, LoginUrl, WebAppInfo и параметра reply_markup.

Источники: <https://core.telegram.org/bots/api#inlinekeyboardbutton> · <https://core.telegram.org/bots/api#loginurl>

### 11. A11. Telegram: пользователь заблокировал бота или не нажал Start

(1) Бот получает обновление `my_chat_member`: «For private chats, this update is received only when the bot is blocked or unblocked by the user»; у заблокировавшего `new_chat_member.status` = `kicked` (объект ChatMemberBanned), при разблокировке — `member`. (2) `sendMessage` возвращает `error_code` 403, `description` «Forbidden: bot was blocked by the user»; для удалённого аккаунта — 403 «Forbidden: user is deactivated». (3) Бот не может написать первым: «Bots can't start conversations with users. A user must either add them to a group or send them a message first»; точный текст ошибки для этого случая в проверенных источниках я не нашёл. Документация предупреждает, что содержимое ошибок может меняться, поэтому логику надо строить на коде 403, а не на тексте.

*Уверенность: высокая.* Тексты 403 взяты из исходного кода официального сервера Bot API: `USER_IS_BLOCKED` → код 403, сообщение «bot was blocked by the user» с префиксом «Forbidden». То, что при блокировке статус именно `kicked`, следует из описания ChatMemberBanned, но дословно для личных чатов не сказано.

Источники: <https://core.telegram.org/bots/api#update> · <https://core.telegram.org/bots/api#chatmemberbanned> · <https://core.telegram.org/bots> · <https://github.com/tdlib/telegram-bot-api/blob/master/telegram-bot-api/Client.cpp>

### 12. A12. Telegram в России: блокировка и замедление (конец 2026)

Роскомнадзор ограничил звонки в августе 2025, с 10 февраля 2026 официально замедляет Telegram. По сводке ru.wikipedia (со ссылками на СМИ) к 10 апреля 2026 доля сбоев достигала 95 %, а Павел Дуров в апреле говорил о 65 млн россиян, ежедневно заходящих через VPN. В ноябре 2026 сообщалось о новой волне: свежие MTProto-прокси перестают работать через минуты (выборочная фильтрация DPI). 27 ноября 2026 часть пользователей сообщала, что Telegram заработал без VPN; 6 декабря 2026 писали о возможной полной блокировке (доступен только анонс, страница не открылась). Итог на начало декабря 2026: в РФ Telegram без VPN или прокси работает нестабильно либо не работает, картина меняется от недели к неделе; официального решения о «полной блокировке» в найденных источниках нет.

*Уверенность: средняя.* Только вторичные источники: РБК 10.02.2026, Коммерсантъ (2026, о подготовке рынка к полной блокировке), SecurityLab (ноябрь 2026), prufy.ru (27.11.2026), techora.ru (06.12.2026, только сниппет).

Источники: <https://www.rbc.ru/technology_and_media/10/02/2026/698afe729a79470c08a17b91> · <https://ru.wikipedia.org/wiki/Блокировка_Telegram_в_России_(2026)> · <https://www.kommersant.ru/doc/8499984> · <https://www.securitylab.ru/news/584861.php> · <https://prufy.ru/news/rossiya_i_mir/195648-telegram_nachal_rabotat_bez_vpn/> · <https://techora.ru/news/v-rossii-vozmozhna-polnaya-blokirovka-telegram-2026-12-06>

### 13. A13. Доступность api.telegram.org с российских хостингов

По сообщениям разработчиков, с марта 2026 `api.telegram.org` с серверов в РФ (упоминаются Selectel, Reg.ru) недоступен без прокси; при этом входящие вебхуки от Telegram могут доходить, а исходящие вызовы — нет. Руководство SSD Nodes от 29.11.2026 отмечает: «На 25 ноября 2026 года мы не нашли официального заявления ни Роскомнадзора, ни Telegram именно о Bot API»; MTProto-прокси ботам не помогает, рабочие варианты — разместить бота за рубежом или пускать HTTPS через зарубежный релей. Из песочницы в США 07.12.2026 `api.telegram.org` отвечал штатно (401 на фиктивный токен). Вывод: сервер бота не размещать в РФ либо предусмотреть исходящий релей.

*Уверенность: средняя.* Habr, 20.03.2026: «с 10 часов адрес https://api.telegram.org/bot недоступен… телеграмм вызывает обработчик, но обратно в телеграмм отправить ничего нельзя». vc.ru, 15.03.2026. Официального подтверждения нет.

Источники: <https://habr.com/ru/posts/1012642/> · <https://vc.ru/id5779154/2795944-blokirovka-telegram-api-v-rossii> · <https://www.ssdnodes.com/learn/lang/ru/telegram-bot-cant-reach-api-telegram-org>

### 14. B1. MAX Bot API: базовый URL, авторизация, TLS

Базовый URL — `https://platform-api2.max.ru` (с 19 июля 2026 запросы нужно направлять на него вместо `platform-api.max.ru` и «добавить сертификат Минцифры в список доверенных»). Авторизация — заголовок `Authorization: <token>` без префикса; «Передача токена через query-параметры больше не поддерживается». Проверка токена: `curl -X GET "https://platform-api2.max.ru/me" -H "Authorization: {access_token}"`. Лимит — 30 запросов в секунду. Ошибки приходят либо как HTTP 200 с `{"success": false, "code": …, "message": …}` (например, у POST/DELETE `/subscriptions`), либо как 4xx/5xx с полями `code` и `message` (`verify.token`, `not.found`, `chat.denied`, `proto.payload`). Сертификат хоста выдан цепочкой «Russian Trusted Sub CA» → «Russian Trusted Root CA» (Минцифры), поэтому Node.js со стандартным набором корневых сертификатов соединение отклонит.

*Уверенность: высокая.* Проверено напрямую 07.12.2026: `openssl s_client` показал сертификат `CN=*.max.ru, O=MAX LLC`, выданный Russian Trusted Sub CA; curl без дополнительного корня завершился ошибкой «unable to get local issuer certificate». Старый хост `platform-api.max.ru` ещё отвечал с публично доверенным сертификатом: 401 `{"code":"verify.token","message":"No access token"}`.

Источники: <https://dev.max.ru/docs-api> · <https://dev.max.ru/docs-api/methods/POST/subscriptions> · <https://dev.max.ru/docs-api/methods/GET/me>

### 15. B2. MAX: получение событий (Webhook и Long Polling)

«Для production-окружения — только Webhook»; Long Polling (`GET /updates`: `limit`, `timeout`, `marker`, `types`) «ограничено по скорости и сроку хранения событий — этот способ не подходит для production-окружения» и допустим для разработки. Одновременно оба способа использовать нельзя; один Webhook-endpoint нельзя подключить к нескольким ботам. Подписка: `POST https://platform-api2.max.ru/subscriptions` с телом `{"url": "https://your-domain.com/webhook", "update_types": ["message_created", "bot_started"], "secret": "your_secret"}`; `secret` — 5–256 символов A-Z a-z 0-9 и дефис, приходит в заголовке `X-Max-Bot-Api-Secret`. Требования к endpoint: HTTPS только на порту 443, сертификат доверенного УЦ или Минцифры (самоподписанные и HTTP не поддерживаются с 25 мая 2026), полная цепочка, ответ HTTP 200 в течение 30 секунд. Повторы: до 10 попыток с интервалами 60 с, 150 с, 375 с и далее с множителем 2,5; если 8 часов нет успешного ответа, бот автоматически отписывается. Типы событий включают `bot_started`, `bot_stopped`, `message_created`, `message_callback`, `message_edited`, `message_removed`, `dialog_removed` и др.

*Уверенность: высокая.* Страницы «Рекомендации по работе с API» и описание `POST /subscriptions`.

Источники: <https://dev.max.ru/docs-api/use-cases/event-notifications> · <https://dev.max.ru/docs-api/methods/POST/subscriptions> · <https://dev.max.ru/docs-api/methods/GET/updates> · <https://dev.max.ru/docs-api/objects/Update>

### 16. B3. MAX: deep links

Формат: `https://max.ru/<никнейм_бота>?start=<payload>`, `payload` «до 128 символов»; «Если payload превышает 128 символов, он не будет передан боту». Допустимый алфавит для `start` не указан (в примерах латиница, цифры и `_`). Бот получает событие `bot_started` с полями `user`, `chat_id`, `payload`. Если диалог уже запущен и не остановлен, событие приходит сразу; если бот не запущен или был остановлен, пользователь сначала нажимает «Начать». Для мини-приложения: `https://max.ru/<ник>?startapp=<payload>`; «поделиться»: `https://max.ru/:share?text=<urlencoded>` (iOS, Android, веб; на десктопе в разработке). Документация советует: «Не передавайте в payload конфиденциальные данные в открытом виде — используйте одноразовые токены или закодированные идентификаторы сессии» — и там же предупреждает: «отправлять авторизационные сообщения через диплинки запрещено».

*Уверенность: высокая.* Раздел «Работа с диплинками»; пример события: `{"update_type":"bot_started", …, "payload":"promo_summer2025"}`. По сведениям из той же документации, диплинки поддерживаются начиная с iOS 2.7.0 и Android 2.9.0.

Источники: <https://dev.max.ru/docs/chatbots/bots-coding/prepare> · <https://dev.max.ru/docs/webapps/introduction> · <https://dev.max.ru/docs-api/objects/Update>

### 17. B4. MAX: отправка сообщений, клавиатуры, лимиты, форматирование

Отправка: `POST https://platform-api2.max.ru/messages?user_id=<user_id>` (или `chat_id`), тело: `text` (до 4000 символов), `attachments`, `link`, `notify` (по умолчанию true), `format` (`markdown` или `html`). Лимит: не более двух сообщений в секунду в один диалог; общий — 30 запросов в секунду. Ответ 403 означает, что пользователь приостановил бота или удалил чат; при остановке приходит событие `bot_stopped`, а по справке «Остановленный чат-бот не сможет присылать вам сообщения, пока вы не запустите его снова». Клавиатура — вложение `{"type":"inline_keyboard","payload":{"buttons":[[…]]}}`: до 210 кнопок, 30 рядов, 7 в ряду (до 3 для `link`, `open_app`, `request_geo_location`, `request_contact`). Типы кнопок: `callback`, `link` (URL до 2048 символов), `request_contact`, `request_geo_location`, `open_app`, `message`, `clipboard`. HTML-разметка: `<b>/<strong>`, `<i>/<em>`, `<u>/<ins>`, `<s>/<del>`, `<code>/<pre>`, `<a href>`, `<mark>`, `<h1>`–`<h4>`, `<blockquote>`; Markdown: `**жирный**`, `*курсив*`, `~~зачёркнутый~~`, `++подчёркнутый++`, `[текст](url)`.

*Уверенность: высокая.* Страницы `POST /messages`, «Клавиатура», «Форматирование текста»; справка help.max.ru об остановке бота.

Источники: <https://dev.max.ru/docs-api/methods/POST/messages> · <https://dev.max.ru/docs-api/use-cases/sending-messages/keyboard> · <https://dev.max.ru/docs-api/use-cases/sending-messages/text-formatting> · <https://dev.max.ru/docs-api/use-cases/event-notifications>

### 18. B5. MAX: request_contact и проверка номера

При нажатии кнопки `request_contact` «пользователь отправит в чат-бот свой контакт и номер телефона, привязанный к профилю в MAX». Бот получает `message_created`, в `message.body.attachments[]` лежит `{"type":"contact","payload":{"vcf_info":"BEGIN:VCARD\r\nVERSION:3.0\r\n…TEL;TYPE=cell:79990000000\r\nFN:Ivan Ivanov\r\nEND:VCARD\r\n","max_info":{…},"hash":"…"}}`. Проверка: `hash` должен совпасть с `HMAC-SHA256(access_token, vcf_info)`; «перед хешированием необходимо преобразовать символы \r\n поля vcf_info в реальные переносы строк». Контакт, отправленный иначе (через «скрепку», пересылкой), приходит без `hash`: «подтвердить, что номер принадлежит пользователю, не получится». То есть номер подтверждён платформой, только если `hash` сошёлся. Дополнительно стоит сверять `payload.max_info.user_id` с `message.sender.user_id` (в документации это не оговорено). Что в формуле ключ, а что сообщение, и в какой кодировке результат (hex или base64), не уточнено; официальный JS-SDK `hash` не проверяет, а только разбирает vCard (`ctx.contactInfo`). Данные можно использовать «только для взаимодействия с текущим чат-ботом»; при этом сама документация приводит сценарий «Зарегистрироваться и авторизоваться в боте… привязать номер телефона».

*Уверенность: высокая.* Раздел «Кнопка request_contact» страницы о клавиатуре; структура сообщения — по описанию объекта Update; код SDK просмотрен в npm-пакете версии 1.1.0.

Источники: <https://dev.max.ru/docs-api/use-cases/sending-messages/keyboard> · <https://dev.max.ru/docs-api/objects/Update> · <https://www.npmjs.com/package/@maxhub/max-bot-api-client-ts>

### 19. B6. MAX: мини-приложения (Bridge, проверка initData)

Мини-приложение существует только внутри бота; URL (https) задаётся в настройках бота на business.max.ru. Подключение: `<script src="https://st.max.ru/js/max-web-app.js"></script>`, объект `window.WebApp` (`initData`, `initDataUnsafe` с `user`, `chat`, `auth_date`, `hash`, `start_param`; `platform`; `openLink`, `openMaxLink`, `requestContact`, `shareContent` и др.). Проверка: взять параметр `WebAppData`, разобрать на пары, убрать `hash`, URL-декодировать, отсортировать по ключу, соединить переводом строки; `secret_key = HMAC-SHA256(key="WebAppData", msg=<токен бота>)`; `hex(HMAC-SHA256(secret_key, launch_params)) == hash`; рекомендуемый срок годности `auth_date` — один час. `window.WebApp.requestContact()` возвращает Promise с `phone`; подлинность проверяется сравнением `hash` от клиента с `HMAC_SHA256(authDate + phone + userId, botToken)`, где параметры идут в алфавитном порядке парами `key=value` через перевод строки, а `phone` — без «+». Ошибки: `client.request_phone.user_refused_provide_phone_number`, `client.request_phone.request_error`.

*Уверенность: высокая.* Страницы «MAX Bridge» и «Валидация данных».

Источники: <https://dev.max.ru/docs/webapps/bridge> · <https://dev.max.ru/docs/webapps/validation> · <https://dev.max.ru/docs/webapps/introduction>

### 20. B7. MAX: кто может создать бота, верификация, модерация

«Подключение к платформе MAX для партнёров и её сервисам — чат-ботам, мини-приложениям, каналам — доступно для юрлиц, ИП и самозанятых, которые являются резидентами РФ»; «Физические лица и нерезиденты пока не смогут пройти верификацию на платформе». Правила определяют разработчика как юрлицо или ИП, «зарегистрированные в соответствии с законодательством Российской Федерации», либо самозанятого (НПД). Казахстанская компания или гражданин бота зарегистрировать не могут. Верификация: организации и ИП — через Госуслуги (роль «Руководитель» или «Администратор») либо банковский ID; самозанятые — через Госуслуги; вход на `https://business.max.ru/self`. Квоты: 5 ботов на юрлицо или ИП, 2 на самозанятого. Модерация бота — «до 48 часов по рабочим дням», изменение настроек отправляет на повторную модерацию. Никнейм назначается автоматически: `id<ИНН>_bot` для юрлиц и ИП, `se<orgid>_bot` для самозанятых; «Выбрать или изменить его пока нельзя». Токен появляется после модерации и «может быть отозван за нарушение Правил платформы». Боты юрлиц и ИП получают бейдж. Сменить владельца бота нельзя.

*Уверенность: высокая.* Справка для организаций, страница подключения, Правила размещения (редакция от 15.10.2026), пользовательская справка: «Создание чат-ботов сейчас доступно только для самозанятых, юридических лиц и ИП, которые являются резидентами РФ».

Источники: <https://dev.max.ru/docs/maxbusiness/connection> · <https://dev.max.ru/help/organization> · <https://dev.max.ru/help/chatbots> · <https://dev.max.ru/docs/chatbots/bots-create/create> · <https://dev.max.ru/docs/legal/rules> · <https://help.max.ru/help/bots/sozdanie_chat-bota/kak_sozdat_svoego_chat-bota_v_max>

### 21. B8. MAX: запрет авторизационных и сервисных сообщений (п. 1.5 Требований)

Разработчику запрещено размещать приложения, которые «используют API либо иную техническую интеграцию… для формирования, передачи или отправки Авторизационных сообщений, Транзакционных сообщений и Сервисных сообщений, а также для рассылки рекламных и маркетинговых или иных массовых сообщений пользователям, за исключением случаев, прямо предусмотренных Договором с Компанией вне зависимости от наличия технической возможности». Авторизационные — сообщения, «содержащие либо инициирующие передачу одноразовых кодов (в т.ч. QR-коды), токенов, ссылок, или иных данных, которые действительны для одного сеанса… и предназначены для аутентификации, идентификации или верификации при взаимодействии со сторонними информационными ресурсами». Сервисные — «информирующие Пользователей о событиях, статусах и (или) действиях, связанных с использованием услуг». Под эти определения формально подпадают и вход в стороннее приложение через диплинк, и уведомления о поездках. При этом собственная документация MAX приводит примеры «отслеживание статуса заказа» через диплинк и «зарегистрироваться и авторизоваться в боте» через `request_contact`. Условия договора и тарифы публично не опубликованы. Справка предупреждает: профиль «может быть заблокирован или отправлен в теневой бан за рассылку».

*Уверенность: высокая.* Тексты цитируются дословно из Требований (редакция от 16.12.2025) и Правил. Как именно MAX применяет п. 1.5 к маленькому боту перевозчика, из документов не следует; сторонний разбор — botfarm.online (01.09.2026).

Источники: <https://dev.max.ru/docs/legal/requirements> · <https://dev.max.ru/docs/legal/rules> · <https://dev.max.ru/docs/chatbots/bots-coding/prepare> · <https://botfarm.online/shop/blog/2026/9/1/chto-zapresheno-chat-botam-v-max-razbor-punkta-15-trebovanij-k-prilozheniyam>

### 22. B9. MAX: пользователи из Казахстана и доступность приложения

Зарегистрироваться в MAX можно по номеру Казахстана (+7), но для иностранных номеров «часть функций может быть недоступна»: нельзя начать чат с пользователями, которые не добавили вас в контакты, нельзя вступать в группы по ссылке; о ботах в этом списке ничего не сказано. Приложение удалено из App Store (начало июня 2026) и из Google Play (16 июля 2026): уже установленные копии работают, на Android установка возможна из RuStore, AppGallery, Galaxy Store, GetApps; заново поставить на iPhone штатно нельзя, а после удаления из App Store сообщалось о проблемах с push-уведомлениями на iPhone. 13 июля 2026 ЕС ввёл санкции против VK и разработчика MAX. Клиенты: Android 8+, macOS 14+, Windows, Linux, веб-версия web.max.ru.

*Уверенность: средняя.* Официальная справка help.max.ru (регистрация по иностранному номеру; «Приложение MAX на текущий момент недоступно в Google Play»). Даты удаления, санкции и проблемы с push — по СМИ от 16.07.2026.

Источники: <https://help.max.ru/help/about/ustanovka_i_registraciya_v_max/gde_i_kak_skachat_prilozhenie_max> · <https://help.max.ru/help/about/ustanovka_i_registraciya_v_max/kak_zaregistrirovatsya_v_max> · <https://kaktus.media/doc/549844_google_play_vsled_za_app_store_ydalil_messendjer_max_i_vse_prilojeniia_sviazannye_s_vk.html> · <https://thecode.media/max-i-vk-udalili-iz-google-play-vsled-za-app-store/>

### 23. B10. MAX: официальные SDK и лицензии

JS/TS: npm-пакет `@maxhub/max-bot-api-client-ts`, версия 1.1.0 от 27.11.2026, лицензия MIT, требует Node.js >= 20.19.0, зависимости `debug`, `form-data`, `vcf`; базовый URL по умолчанию `https://platform-api2.max.ru`; `bot.start()` по умолчанию использует polling, есть класс `Webhook` с `secret`; помощники `Keyboard.button.requestContact(text)`, `.link`, `.callback`, `.openApp`, `.requestGeoLocation`; `bot.api.sendMessageToUser(userId, text, extra)`. Go: `github.com/max-messenger/max-bot-api-client-go` (лицензию проверить не удалось). Также есть OpenAPI-схема `github.com/max-messenger/api-schema`. Для нашего объёма (несколько методов) достаточно собственного тонкого клиента на `fetch`, что упрощает и подключение корневого сертификата Минцифры.

*Уверенность: высокая.* Метаданные npm и распакованный tarball пакета версии 1.1.0 (файл LICENSE — MIT). README пакета ещё упоминает получение токена у «Master Bot», тогда как документация платформы говорит о business.max.ru.

Источники: <https://www.npmjs.com/package/@maxhub/max-bot-api-client-ts> · <https://github.com/max-messenger/max-bot-api-client-ts> · <https://github.com/max-messenger/max-bot-api-client-go> · <https://dev.max.ru/docs/chatbots/bots-coding/js>

### 24. B11. MAX: доступность API из-за пределов России

Сетевых ограничений по географии не обнаружено: из песочницы в США 07.12.2026 `platform-api2.max.ru` принимал TLS-соединения (ошибка была только в недоверенном корневом сертификате), `platform-api.max.ru` отвечал по HTTP, `max.ru`, `web.max.ru`, `st.max.ru` отдавали 200. Для сервера в Казахстане понадобится: корневой сертификат Минцифры для исходящих вызовов и входящий HTTPS на 443 для вебхуков MAX. Диапазоны IP-адресов, с которых MAX шлёт вебхуки, в прочитанной документации не указаны.

*Уверенность: средняя.* Прямая проверка curl и openssl; HTTP-ответ от `platform-api2.max.ru` получен не был, так как проверку сертификата я не отключал.

Источники: <https://dev.max.ru/docs-api>

### 25. C1. WhatsApp: «входа через WhatsApp» нет

Официального бесплатного продукта «вход через WhatsApp» в документации Meta не найдено. Документированный способ подтверждения номера — одноразовый код в authentication-шаблоне WhatsApp Business Platform (кнопки copy-code, one-tap, zero-tap); каждое доставленное сообщение оплачивается. Дополнительный риск: в 2026 г. вводятся имена пользователей и BSUID — в вебхуках может не быть номера телефона, поэтому схема «входящее сообщение доказывает номер» ненадёжна.

*Уверенность: средняя.* Отсутствие продукта доказать нельзя; вывод сделан по разделам документации о шаблонах аутентификации и BSUID.

Источники: <https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/authentication-templates/authentication-templates> · <https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids>

### 26. C2. WhatsApp Business Platform: модель цен 2026

С 1 июля 2025 оплата за каждое доставленное сообщение от бизнеса; ставка зависит от категории (marketing, utility, authentication, service) и кода страны получателя. С 1 октября 2026 снова оплачиваются service-сообщения (вне шаблонов, в 24-часовом окне), но каждому бизнес-номеру даётся 1000 бесплатных service-сообщений в месяц; utility-шаблоны внутри открытого окна тоже снова платные. Ставки в USD с 01.10.2026: Казахстан — marketing 0,0604, utility 0,018, authentication 0,018, authentication-international 0,16, service 0,018; Россия — marketing 0,0802, utility 0,04, authentication 0,04, service 0,04. Казахстан с 01.10.2026 — отдельный рынок в прайс-листе. Опубликованы новые ставки с 1 января 2027 (не анализировал).

*Уверенность: высокая.* Официальная страница цен («Updated: Dec 2, 2026») и приложенный к ней файл ставок в USD, разобранный напрямую.

Источники: <https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing>

### 27. C3. WhatsApp: онбординг, лимиты, доступность для РФ и Казахстана

Онбординг: аккаунт Meta, регистрация разработчика, приложение с продуктом WhatsApp, бизнес-портфолио, WhatsApp Business Account, бизнес-номер, способ оплаты, вебхук, согласие получателей. Новое портфолио может писать 250 уникальным пользователям в сутки вне окна обслуживания; лимит растёт до 2000 после верификации бизнеса или 2000 качественных доставок за 30 дней. Не допускаются бизнесы и получатели из Кубы, Ирана, КНДР, Сирии, Крыма, Донецка и Луганска; России и Казахстана в списке нет, оба присутствуют в прайс-листе. Практическую возможность оплаты и верификации для российского юрлица я не проверял.

*Уверенность: средняя.* «Businesses in Cuba, Iran, North Korea, Syria, and three sanctioned regions in Ukraine (Crimea, Donetsk, Luhansk) are not eligible to use the WhatsApp Business Platform».

Источники: <https://developers.facebook.com/documentation/business-messaging/whatsapp/support> · <https://developers.facebook.com/documentation/business-messaging/whatsapp/messaging-limits> · <https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started>

### 28. C4. WhatsApp в России

11–12 февраля 2026 домены `whatsapp.com` и `web.whatsapp.com` исключены из Национальной системы доменных имён; СМИ и сама компания описывают это как переход к полной блокировке, без VPN мессенджер у большинства не работает. Роскомнадзор в декабре 2025 и январе 2026 заявлял, что оснований снимать ограничения нет; в публикации от 05.12.2026 регулятор называл меры «частичными ограничениями». По сообщению на Habr, домен `wa.me` в феврале 2026 оставался в НСДИ. Вывод: для пассажиров в России WhatsApp как канал ненадёжен; для Казахстана ограничений я не искал.

*Уверенность: средняя.* Только вторичные источники; формулировки расходятся («полная блокировка» у СМИ и WhatsApp, «частичные ограничения» у регулятора).

Источники: <https://expert.ru/news/domen-whatsapp-propal-iz-dns-serverov-roskomnadzora> · <https://3dnews.ru/1136726> · <https://www.cnews.ru/news/top/2026-02-11_po_primeru_youtubevlasti_okonchatelno> · <https://www.rbc.ru/rbcfreenews/6968d9019a79475534fbb110> · <https://spbnews78.ru/society/2026/12/05/396786.html>

### 29. C5. WhatsApp: ссылки click-to-chat и «поделиться» из веб-приложения

Официальные форматы: `https://wa.me/<number>` — номер в полном международном формате без нулей, скобок, дефисов и знака «+»; с текстом — `https://wa.me/whatsappphonenumber?text=urlencodedtext`; только текст с выбором получателя — `https://wa.me/?text=urlencodedtext`. Для системного меню «Поделиться» в вебе есть `navigator.share({title, text, url})`: нужен HTTPS и вызов из обработчика клика; отказ пользователя даёт `AbortError`. По caniuse поддерживается в Safari на iOS с 12.2, Chrome для Android, Samsung Internet с 8.2; в десктопном Firefox не поддерживается; строки для Android WebView нет — в APK надёжнее плагин `@capacitor/share` (нативный диалог; в вебе он сам использует Web Share API, «web support is currently spotty»). Схему `whatsapp://send?text=` по официальным источникам я не проверял.

*Уверенность: высокая.* Справка WhatsApp, прочитанная 07.12.2026: «Use https://wa.me/<number> where the <number> is a full phone number in international format. Omit any zeroes, brackets, or dashes». MDN и документация Capacitor (версия плагина v9).

Источники: <https://faq.whatsapp.com/5913398998672934> · <https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share> · <https://caniuse.com/web-share> · <https://capacitorjs.com/docs/apis/share>

### 30. D1. VK: ссылки «написать»

Сообществу: `vk.me/<короткое_имя>` (пример `vk.me/apiclub`) или `vk.me/club<ID>`; с меткой источника — `vk.me/<group_name>?ref=<ref>&ref_source=<ref_source>` либо `vk.com/write-<group_id>?ref=<ref>&ref_source=<ref_source>`; значения приходят в событии `message_new`. Пользователю: `vk.me/id<ID>` — «При переходе по ссылке сразу откроется мессенджер».

*Уверенность: высокая.* Справка VK: «Для этого укажите [vk.me/id пользователя|ваш текст] или [vk.me/clubXXXXXXXXX|ваш текст]»; документация сообщений сообществ.

Источники: <https://vk.ru/faq18350> · <https://dev.vk.ru/en/api/community-messages/getting-started> · <https://vk.ru/blog/vkme>

### 31. D2. VK ID: вход и телефон

VK ID — OAuth 2.1 (Authorization Code + PKCE), есть SDK для Web, Android, iOS. Доступы: `vkid.personal_info` (по умолчанию), `email`, `phone`. Телефон — расширенный доступ: «Чтобы работать с расширенными доступами, подтвердите профиль бизнеса». Немаскированные данные отдаёт `id.vk.ru/oauth2/user_info` (поле `phone`), маскированные — `id.vk.ru/oauth2/public_info`. Верификация бизнес-профиля обязательна (без неё приложения новых клиентов блокируются через 60 дней после создания первого приложения); предусмотрен отдельный порядок для нерезидентов РФ. Явного признака «телефон подтверждён» в ответе нет (поле `verified` относится к статусу аккаунта). Для приложения на несколько сотен пассажиров это лишняя бюрократия; VK оставить кнопкой связи.

*Уверенность: средняя.* Разделы документации VK ID о доступах, получении данных пользователя и верификации бизнес-профиля.

Источники: <https://id.vk.ru/about/business/go/docs/ru/vkid/latest/vk-id/connection/start-integration/auth-flow-web> · <https://id.vk.ru/about/business/go/docs/ru/vkid/latest/vk-id/connection/api-description>

### 32. D3. MAX: ссылки на чат с человеком

Документированной ссылки на чат по номеру телефона (аналога `wa.me`) в MAX нет: официальная справка описывает поиск «Найти по номеру» внутри приложения, пригласительную ссылку («Пригласить по ссылке») и QR-код профиля. По сторонним инструкциям (март 2026) личная ссылка имеет вид `https://max.ru/u/<длинный код>` и копируется в приложении через QR-код профиля и «Поделиться»; в официальных документах этого формата я не нашёл. Официально документированы ссылка на бота `https://max.ru/<никнейм>` и ссылка «поделиться» `https://max.ru/:share?text=<текст>`.

*Уверенность: средняя.* help.max.ru: «Перейдя по ней, он сможет сразу найти вас и написать сообщение»; формат `/u/` — только vc.ru и другие сторонние статьи.

Источники: <https://help.max.ru/help/contacts/upravlenie_kontaktami/kak_priglasit_v_max_nuzhnogo_cheloveka> · <https://help.max.ru/help/messages/kto-mozhet-pisat-mne> · <https://vc.ru/marketing/2793225-kak-sozdat-slinku-na-max> · <https://dev.max.ru/docs/webapps/introduction>

## Что выяснить не удалось

- Есть ли у перевозчика российское ООО, ИП или самозанятый? Без этого бот в MAX невозможен: нерезиденты и физлица верификацию не проходят.
- Как MAX на практике применяет п. 1.5 Требований к маленькому боту, который подтверждает номер и шлёт уведомления о поездке? Условия договора и тарифы не опубликованы — нужен письменный ответ поддержки.
- Работает ли кнопка `request_contact` в актуальных Telegram Desktop, macOS и Web: в документации не описано, найдены только старые баг-репорты. Проверить на реальных клиентах.
- MAX, проверка контакта: в формуле `HMAC-SHA256(access_token, vcf_info)` не уточнено, что ключ, а что сообщение, и в какой кодировке приходит `hash`. Проверить на реальном сообщении.
- Могут ли аккаунты MAX, зарегистрированные на казахстанские номера, запускать ботов и получать от них сообщения: справка перечисляет ограничения для чатов с людьми, о ботах не сказано.
- Официальный источник и отпечаток корневого сертификата Минцифры (Russian Trusted Root CA): страница gosuslugi.ru/crt через curl не отрисовалась, файл я не проверял.
- Точный текст ошибки Telegram при попытке написать пользователю, который не запускал бота, и формат `contact.phone_number` (с «+» или без) в официальных источниках не найдены.
- Доступность `api.telegram.org`, `t.me` и работа Telegram и WhatsApp в Казахстане в этой сессии не проверялись — нужно проверить с выбранного хостинга и на устройствах.
- Юридические вопросы, которые я не исследовал: локализация персональных данных граждан РФ (152-ФЗ) при сервере в Казахстане; российские требования к способам авторизации на сайтах российских владельцев (по памяти, поправки к 149-ФЗ, действующие с 01.12.2023, ограничивают авторизацию через иностранные сервисы — не проверено); законодательство Казахстана о персональных данных; последствия санкций ЕС против разработчика MAX. Нужен юрист.
- Текущее состояние push-уведомлений MAX на iPhone после удаления из App Store неизвестно (сообщение о проблемах датировано 16.07.2026).
- Не проверены: официальный формат личной ссылки MAX (`https://max.ru/u/…` — только сторонние источники); диапазоны IP-адресов вебхуков MAX; лицензия Go-SDK MAX; схема `whatsapp://send?text=`; ставки WhatsApp с 01.01.2027; поддержка Web Share API в Android WebView.
- Telegram Mini App `requestContact`: документация не описывает, каким сообщением номер попадает боту. Если понадобится как запасной способ для настольных клиентов — проверить на практике.
- Статус Telegram в России меняется от недели к неделе (27.11.2026 — сообщения о работе без VPN, 06.12.2026 — о возможной полной блокировке). Перед релизом перепроверить.
