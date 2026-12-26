# Network Fix для bb

Экспериментальный серверный плагин для bb 0.52.x. Исправляет настройки
соединений Node.js внутри процесса bb, чтобы снизить вероятность
UND_ERR_CONNECT_TIMEOUT и связанных с ним ошибок 502 Account Pooler.

Не требует sudo, не меняет настройки Linux, не отключает IPv6 во всей системе
и не изменяет сам AppImage. Аккаунты, токены и лимиты не затрагиваются.

## Установка

Запусти bb IDE обычным способом и установи плагин прямо с GitHub:

```bash
~/.bb/bin/bb plugin install git:https://github.com/dimmastro/bb-plugin-network-fix.git@v0.1.0
~/.bb/bin/bb plugin list
~/.bb/bin/bb network-fix status
```

Если bb доступен в PATH, вместо ~/.bb/bin/bb можно писать bb.
Также можно установить из локальной копии репозитория:

```bash
cd ~/Projects/bb-plugin-network-fix
~/.bb/bin/bb plugin build
~/.bb/bin/bb plugin install .
~/.bb/bin/bb plugin list
~/.bb/bin/bb network-fix status
```

Команда build при необходимости скачает официальный инструментарий bb.
Плагин не имеет сторонних зависимостей. Не ставь несвязанный системный
пакет с именем bb.

Проверь, что в status указано:

```text
Mode: balanced
Effective DNS order: ipv4first
Effective family auto-selection: true
Effective attempt interval: 3000 ms
Policy matches live defaults: true
```

Если ранее ты временно отключил IPv6 командами sysctl и исходные значения
были 0, верни его:

```bash
sudo sysctl -w net.ipv6.conf.all.disable_ipv6=0
sudo sysctl -w net.ipv6.conf.default.disable_ipv6=0
```

Полностью закрой bb и запусти его обычным способом, без NODE_OPTIONS.
Отправь несколько сообщений через Account Pooler. Проверь, что за
несколькими успешными ответами не следуют повторные ошибки 502.
При необходимости также протестируй вход в аккаунт.

## Режимы и настройки

Открой Settings → Installed plugins → Network Fix.

| Режим (в интерфейсе) | Действие |
| --- | --- |
| Balanced | Приоритет IPv4, автоматический выбор семейства адресов сохраняется, интервал 3000 мс по умолчанию |
| IPv4 first | Приоритет IPv4 и отключение автоматического перебора семейств адресов в Node.js |
| System defaults | Возврат исходных настроек процесса, если плагин всё ещё владеет изменёнными значениями |

Значение 3000 мс — интервал попытки подключения к адресу, а не тайм-аут
всего HTTP-запроса. Можно выбрать 1000, 2000, 3000, 5000 или 8000 мс.

Если режим Balanced не помог, выбери 5000 мс или переключись на IPv4 first.
IPv4 first — предпочтение IPv4, а не системный запрет IPv6; узел, имеющий
только IPv6-адрес, может всё равно использовать IPv6.

Настройки сохраняются в самом bb и применяются при старте автоматически.
Для новых соединений они меняются сразу; чтобы исключить старые открытые
соединения, после окончания активных задач перезапусти bb.

## Диагностика

```bash
~/.bb/bin/bb network-fix status
~/.bb/bin/bb network-fix doctor
~/.bb/bin/bb network-fix doctor --json
~/.bb/bin/bb plugin logs network-fix -n 30
```

Doctor проверяет два фиксированных адреса (ChatGPT Responses и OpenAI Auth)
через Node fetch, IPv4 и IPv6. Это неавторизованные HEAD-запросы:
нет токенов, чтения auth.json, cookies аккаунтов или передачи диагностических
логов сторонним сервисам.

HTTP-статус 200, 401, 403 или 405 означает, что HTTP-соединение установлено.
Это не проверка реальной авторизации или доступности модели. IPv6 может
оставаться недоступным, даже если IPv4 и Node fetch работают нормально.
Прямые IPv4/IPv6-проверки не используют HTTP-прокси, а обычный fetch может
отличаться от диспетчера Pooler.

Настройки через терминал:

```bash
~/.bb/bin/bb plugin config network-fix set mode balanced
~/.bb/bin/bb plugin config network-fix set attemptTimeoutMs 5000
~/.bb/bin/bb plugin config network-fix set mode ipv4-first
~/.bb/bin/bb plugin config network-fix set mode system
```

## Как отключить

```bash
~/.bb/bin/bb plugin config network-fix set mode system
~/.bb/bin/bb plugin disable network-fix
```

Удалить можно через интерфейс bb или:
`~/.bb/bin/bb plugin remove network-fix`.

Плагин возвращает прежние значения сетевых параметров, если никто другой
не изменил их за время работы. После отключения лучше перезапустить bb для
создания новых соединений. История диалогов и аккаунты Pooler сохраняются.

## Важные ограничения

Это первый экспериментальный релиз. API настроек, CLI и жизненного цикла
взят из исходников bb 0.52.0. Прошли 19 автоматических тестов, официальная
сборка и установка на изолированном сервере bb 0.52.0; см. VERIFICATION.md.
Сам плагин необходимо проверить ещё и на
конкретном Linux AppImage с включённым IPv6. Настройки процессные, поэтому
другие серверные плагины bb тоже могут их использовать. Библиотеки с
собственными явными сетевыми параметрами могут игнорировать настройки Node.

Плагин не предназначен для исправления всех ошибок 502, сбоев OpenAI,
истёкшей авторизации, лимитов или системных проблем сети.
