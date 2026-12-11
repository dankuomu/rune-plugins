import { Plugin } from "@opencode/plugin/tui"
import { daily } from "./rpc.js"
import { formatFull } from "./format.js"

export default Plugin.define({
  id: "opencode-daily",
  setup(context) {
    const openSummary = async () => {
      try {
        const summary = await context.client.rpc(daily).summary({})
        context.ui.dialog.alert({
          title: "Сводка за день",
          message: formatFull(summary),
        })
      } catch (err) {
        context.ui.toast.show({
          title: "Сводка за день",
          message: `Не удалось получить данные: ${err?.message || err}`,
          variant: "error",
        })
      }
    }

    // Commands: palette entry, `/daily` slash, and nothing bound to a key so we
    // never fight the host for a chord.
    context.keymap.layer(() => ({
      commands: [
        {
          id: "opencode-daily.summary",
          title: "Сводка за день",
          description: "Деньги, токены, холодный кеш, топ моделей и бесплатные модели OpenRouter",
          group: "Сводка",
          palette: true,
          slash: { name: "daily" },
          suggested: true,
          run: () => {
            void openSummary()
          },
        },
      ],
    }))
  },
})
