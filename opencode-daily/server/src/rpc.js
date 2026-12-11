/**
 * The RPC contract shared by the server, terminal and desktop halves.
 *
 * This is a plain `Rpc.PortableDefinition`: `Rpc.define` only returns the
 * object it is given, so we skip the import and keep this module framework
 * free. That way the same file bundles into the GUI, runs on the server and is
 * imported by the TUI without dragging in any SDK.
 */
export const daily = {
  id: "opencode-daily",
  methods: {
    summary: {
      input: {
        type: "object",
        properties: {
          /** Skip the server-side 60s memo and read sessions again. */
          refresh: { type: "boolean" },
          /** Optional local day key (YYYY-MM-DD) to place at the top instead of "today". */
          day: { type: "string" },
        },
        additionalProperties: false,
      },
      output: { type: "object", additionalProperties: true },
    },
  },
  events: {},
}
