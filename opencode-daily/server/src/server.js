import { Plugin } from "@opencode/plugin"
import { daily } from "./rpc.js"
import { collectSummary } from "./collect.js"

export default Plugin.define({
  id: "opencode-daily",
  async setup(ctx) {
    const registration = await ctx.rpc.register(daily, {
      summary: (input) => collectSummary(ctx, input ?? {}),
    })

    return () => registration.dispose()
  },
})
