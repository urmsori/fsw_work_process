# VSCode Extension
VSCode 확장

Edit work processes in VSCode. The extension runs the [tools](../tool/README.md) with the Node that ships inside VSCode, so no separate Node.js install is needed.

## Install

1. Download `work_process_editor.vsix` from the Release.
2. In the Extensions panel, open `...` and choose `Install from VSIX`.
3. Open the folder that holds the work processes. An empty folder also works.

## Commands

Press `Ctrl+Shift+P` and type `Work Process`.

- `Open Editor` opens the editor inside VSCode. In a folder without a work process, it offers to create the `work_process` folder and the `README.md` that defines the format.
- `Open Editor in Browser` opens the same editor in the browser. Use it to download diagrams or files. The editor inside VSCode cannot download.
- `Check and Build BPMN` checks the documents and writes a `.bpmn` and a `.svg` for each work process.
- `Sync with Confluence` compares the folder with a Confluence page, shows what will be uploaded and downloaded, and makes both sides the same. For something changed on both sides, it shows both versions side by side and asks which one to keep.
- `Add Confluence Page` asks for the page address, the page ID, a name and the token. Run it again with the same name to change a page or its token.
- `Remove Confluence Page` removes a page from the list. The page on Confluence is not changed.
- `Set Up Jira` asks for the Jira server address, the project and issue type for new issues, the name of the start date field, and the token. Then open a work schedule in the editor and press `Jira`.
- `Export Editor Files for Confluence` writes `work_process_editor.js`, `confluence_macro.html` and `work_process_editor.html` to a folder you choose.

## What it does

- When a document under `work_process` changes, it checks again and puts the problems in the Problems panel.
- In a markdown file, `workitem` inserts the frame of a work item.
- Moving a file updates the links to it. Broken links appear in the Problems panel.
- When the editor calls an LLM, Confluence or Jira, the extension makes the call. A browser block on other sites does not matter.

## Confluence pages

- You can add several pages. Each one is a top page that holds the work processes.
- `Sync with Confluence` asks which page to use when there are several. The `Confluence 동기화` button in the editor uses the page chosen last.
- The pages are saved in the workspace setting `workProcess.confluence.pages`.
- Tokens are saved in VSCode secret storage, one per Confluence address. They are never written to the repository.
- The last synced state is saved in VSCode workspace storage, one per page.

## Jira

- Jira Server or Data Center 8.14 or later. Jira Cloud is not supported.
- The settings are saved in the workspace settings `workProcess.jira.*`. The token is saved in VSCode secret storage and is never written to the repository.
- The last synced state is saved in VSCode workspace storage.

## Build

```bash
node vscode_extension/pack.js
```

This collects what goes into the extension under `out/`. GitHub Actions then runs `vsce package` in `out/` and uploads the result to the Release.

- `extension.js` is the extension.
- `package.json` defines the commands and settings. The version follows the editor version.
- `pack.js` collects the tools and the editor into `out/`.
