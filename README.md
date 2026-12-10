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

## Layout of a plugin

Each plugin is a folder with:

- `plugin.toml` — id, name, version, contract (see `plugins/plugin.schema.json` in the
  [opencode-rune](https://github.com/anomalyco/opencode-rune) repo)
- `init.js` — window half: `plugin.defineWindow((ctx) => { ... })`

State lives in the host Store (`ctx.GetService("Store")`), keyed by session id.

## License

MIT
