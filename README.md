# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.

## Let AI assistants use Botion (MCP)

The Mac app runs a local MCP server so Claude (or any MCP client) can search, read and edit your pages.
It only listens on `127.0.0.1`, and every request needs the secret token in
`~/Library/Application Support/Botion/mcp.json` (readable only by you). Edits show up live and can be undone with ⌘Z.

Tools: `search_pages`, `get_page`, `create_page`, `append_to_page`, `replace_page_content`, `update_page`, `trash_page`, `restore_page`.

Add it to Claude Code (starts Botion in the background if it isn't open):

```bash
claude mcp add botion --scope user -e ELECTRON_RUN_AS_NODE=1 -- "/Applications/Botion.app/Contents/MacOS/Botion" "/Applications/Botion.app/Contents/Resources/app.asar.unpacked/desktop/mcp-bridge.cjs"
```

For Claude Desktop, add the same command to `claude_desktop_config.json` under `mcpServers.botion`
(`command`, `args`, and `env: { "ELECTRON_RUN_AS_NODE": "1" }`).
To turn it off, set `"enabled": false` in `mcp.json` and restart Botion.
