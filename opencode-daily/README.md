# opencode-daily

Сводка за день для OpenCode: деньги, токены, холодный кеш, тренд расходов и модели
OpenRouter (цены вход/выход, AA, бесплатные, лучшее соотношение).

Плагин из двух половин:

| Где | Что даёт |
| --- | --- |
| `server/` | npm-плагин для серверной части OpenCode: RPC `opencode-daily/summary` и TUI-команда `/daily` |
| `plugin.toml`, `init.js` | панель в **OpenCode (Rune)**: карточки «сегодня / вчера / месяц», пай-чарты, OpenRouter |

Обе половины берут данные из одних и тех же сессий OpenCode.

## Установка

### 1. Серверная часть (нужна для обеих)

```sh
cp -R server ~/.config/opencode/plugins/opencode-daily
```

и добавьте путь в `~/.config/opencode/opencode.json`:

```json
"plugins": ["/Users/<you>/.config/opencode/plugins/opencode-daily"]
```

Перезапустите OpenCode. Проверка:

```sh
opencode api POST /api/rpc/opencode-daily/summary -H 'content-type: application/json' -d '{"input":{}}'
```

### 2. Панель в Rune

```sh
PLUGINS="$HOME/Library/Application Support/rune-opencode/plugins"   # Linux: ~/.local/share/rune-opencode/plugins
mkdir -p "$PLUGINS/opencode-daily"
cp plugin.toml init.js "$PLUGINS/opencode-daily/"
```

Перезапустите OpenCode (Rune) и разрешите плагин на первом запуске.

## Использование

- Палитра команд (⌃K) → «Сводка за день»; горячая клавиша ⌃⇧D; слэш-команда `/daily` в TUI.
- Карточки «Сегодня / Вчера / Месяц» кликабельны — переключают пай-чарты расходов по моделям и проектам.
- Наведение на пай-чарт подсвечивает сегмент и показывает модель, сумму и долю.
- В колонках OpenRouter — пагинация по 5 строк: лучший баланс (умная половина по AA, дальше по цене),
  быстрые и дешёвые, лучшие по AA, бесплатные. Цены — $ за 1M: вход | выход | AA.

## Необязательно: баланс OpenRouter

Каталог и цены работают без ключа. Баланс — только с `OPENROUTER_API_KEY` в окружении,
из которого стартует OpenCode.

## Лицензия

MIT
