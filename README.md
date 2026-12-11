# rune-plugins

Community plugins for **OpenCode (Rune)** desktop (Psychoscript).

## Install a plugin

Copy the plugin folder into your Rune data dir:

```sh
PLUGINS="$HOME/Library/Application Support/rune-opencode/plugins"
mkdir -p "$PLUGINS"
cp -R session-folders "$PLUGINS/session-folders"
```

Restart OpenCode (Rune). On first run it asks to trust the new plugin — accept.

## Plugins

### [session-folders](session-folders/)

Folders and tags for sessions, across projects. Drag a session onto a folder,
search by title/folder/tag, collapse groups. Command: **Session Folders: показать** (`/folders`).

### [opencode-daily](opencode-daily/)

Daily cost summary: today / yesterday / month cards, cost pies by model and project,
token mix, cold cache, 30-day trend, and OpenRouter model lists (input/output price,
AA index, free models, best value). Needs its server half — see the plugin's README.
Command: **Сводка за день** (`/daily`).

## Layout of a plugin

Each plugin is a folder with:

- `plugin.toml` — id, name, version, contract (see `plugins/plugin.schema.json` in the
  [opencode-rune](https://github.com/anomalyco/opencode-rune) repo)
- `init.js` — window half: `plugin.defineWindow((ctx) => { ... })`

State lives in the host Store (`ctx.GetService("Store")`), keyed by session id.

## License

MIT
