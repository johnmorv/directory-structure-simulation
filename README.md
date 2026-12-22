# Directory Structure Simulation

An interactive Operating Systems academic web application demonstrating a **Tree-Structured Directory System** with real server-side filesystem persistence.

## Features (All 13 Core Operations)

### Directory Operations
1. **Create Directory** — Create folders inside the currently selected parent directory.
2. **Create Subdirectory** — Create nested subdirectories to any reasonable depth while preserving parent-child hierarchy.
3. **Rename Directory** — Rename directories while preserving all nested files and subdirectories.
4. **Delete Directory** — Recursively delete directories and their contents with confirmation (Root directory is protected).

### File Operations
5. **Create File** — Create files (`.txt`, `.md`, `.json`, `.log`, `.csv`, etc.) with filename/extension validation and duplicate prevention.
6. **Rename File** — Rename files while preserving their contents.
7. **Delete File** — Delete individual files with confirmation.
8. **Edit File** — Built-in text editor with live Saved/Unsaved status, line/character/byte metrics, `Ctrl+S` save shortcut, and unsaved-changes guard.
9. **Copy File** — Copy files across directories with intelligent `(copy)` naming conflict resolution.
10. **Move File** — Move files between directories while preserving contents and removing the source.
11. **Copy Directory** — Recursively duplicate entire directory subtrees with all nested files and folders.
12. **Move Directory** — Relocate directories while preventing invalid moves into self or descendant subdirectories.
13. **Transfer File Content** — Copy content from a source file to a destination file in **Append** or **Replace** mode (with explicit confirmation before replacing), without deleting either file.

## Technology Stack

- **Frontend:** HTML5, CSS3, Vanilla JavaScript
- **Backend:** Node.js, Express.js
- **Storage:** Node.js `fs/promises` operating inside an isolated `storage/workspace/` directory

## Project Structure

```text
Simulation/
├── public/
│   ├── index.html
│   ├── style.css
│   └── script.js
├── storage/
│   └── workspace/
├── server.js
├── package.json
├── .gitignore
└── README.md
```

## Running Locally

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the server:
   ```bash
   npm start
   ```
3. Open your browser to `http://localhost:3000` (or set `PORT` via environment variable, e.g. `PORT=8080 npm start`).

On first startup, if `storage/workspace/` does not exist, the server automatically creates it and seeds a sample academic directory tree (`Documents/`, `Pictures/`, `Downloads/`). All subsequent changes persist across page refreshes and server restarts.

## Deployment & Storage Requirements

- The application serves its frontend directly through Express (`public/`) and listens on `process.env.PORT || 3000`.
- **Persistent Disk Requirement:** Because this simulation stores its directory hierarchy and file contents directly on the local filesystem inside `storage/workspace/`, **the hosting platform must provide persistent writable storage** (e.g., a mounted persistent disk/volume on Render, Railway, Fly.io, or a VPS). Ephemeral container filesystems (such as standard serverless functions or unbacked dynos) will reset `storage/workspace/` on redeploys or restarts.
