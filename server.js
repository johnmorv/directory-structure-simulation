const express = require('express');
const path = require('path');
const fs = require('fs/promises');

const app = express();
const PORT = process.env.PORT || 3000;
const WORKSPACE_ROOT = path.resolve(__dirname, 'storage', 'workspace');

app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const RESERVED_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9'
]);

const INVALID_CHARS_REGEX = /[<>:"/\\|?*\x00-\x1f]/;

class AppError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

function normalizeRelPath(rawPath = '') {
  if (typeof rawPath !== 'string') {
    throw new AppError('Invalid path format.', 400);
  }
  if (rawPath.includes('\0')) {
    throw new AppError('Invalid characters in path.', 400);
  }

  const cleaned = rawPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!cleaned) return '';

  const segments = cleaned.split('/').filter(Boolean);
  for (const seg of segments) {
    if (seg === '.' || seg === '..' || INVALID_CHARS_REGEX.test(seg)) {
      throw new AppError('Invalid path segment detected.', 400);
    }
  }
  return segments.join('/');
}

function resolveSafePath(relPath = '') {
  const normalized = normalizeRelPath(relPath);
  const absPath = normalized
    ? path.resolve(WORKSPACE_ROOT, ...normalized.split('/'))
    : WORKSPACE_ROOT;

  if (absPath !== WORKSPACE_ROOT && !absPath.startsWith(WORKSPACE_ROOT + path.sep)) {
    throw new AppError('Access denied: path outside workspace.', 403);
  }

  return { normalized, absPath };
}

function validateItemName(name, isFile = false) {
  if (typeof name !== 'string') {
    throw new AppError('Name must be a string.', 400);
  }
  const trimmed = name.trim();
  if (!trimmed) {
    throw new AppError(isFile ? 'File name cannot be empty.' : 'Directory name cannot be empty.', 400);
  }
  if (trimmed.length > 100) {
    throw new AppError('Name cannot exceed 100 characters.', 400);
  }
  if (trimmed === '.' || trimmed === '..') {
    throw new AppError('Invalid name.', 400);
  }
  if (INVALID_CHARS_REGEX.test(trimmed)) {
    throw new AppError('Name contains invalid characters (< > : " / \\ | ? *).', 400);
  }
  if (trimmed.endsWith('.') || trimmed.endsWith(' ')) {
    throw new AppError('Name cannot end with a dot or space.', 400);
  }

  const stem = isFile ? trimmed.split('.')[0] : trimmed;
  if (RESERVED_NAMES.has(stem.toUpperCase())) {
    throw new AppError(`"${stem}" is a reserved system name.`, 400);
  }

  if (isFile) {
    const lastDot = trimmed.lastIndexOf('.');
    if (lastDot <= 0 || lastDot === trimmed.length - 1) {
      throw new AppError('File must include a valid extension (e.g., notes.txt).', 400);
    }
    const ext = trimmed.slice(lastDot + 1);
    if (!/^[a-zA-Z0-9]{1,12}$/.test(ext)) {
      throw new AppError('File extension must be 1-12 alphanumeric characters.', 400);
    }
  }

  return trimmed;
}

async function pathExists(absPath) {
  try {
    await fs.lstat(absPath);
    return true;
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
}

async function assertDirectory(absPath, label = 'Directory') {
  let stat;
  try {
    stat = await fs.lstat(absPath);
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new AppError(`${label} not found.`, 404);
    }
    throw err;
  }
  if (!stat.isDirectory()) {
    throw new AppError(`${label} is not a directory.`, 400);
  }
  return stat;
}

async function assertFile(absPath, label = 'File') {
  let stat;
  try {
    stat = await fs.lstat(absPath);
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new AppError(`${label} not found.`, 404);
    }
    throw err;
  }
  if (!stat.isFile()) {
    throw new AppError(`${label} is not a file.`, 400);
  }
  return stat;
}

async function getUniqueCopyName(destDirAbs, originalName, isDir) {
  let candidate = originalName;
  if (!(await pathExists(path.join(destDirAbs, candidate)))) {
    return candidate;
  }

  let stem = originalName;
  let ext = '';
  if (!isDir) {
    const dotIndex = originalName.lastIndexOf('.');
    if (dotIndex > 0) {
      stem = originalName.slice(0, dotIndex);
      ext = originalName.slice(dotIndex);
    }
  }

  let counter = 1;
  while (counter < 1000) {
    const suffix = counter === 1 ? ' (copy)' : ` (copy ${counter})`;
    candidate = `${stem}${suffix}${ext}`;
    if (!(await pathExists(path.join(destDirAbs, candidate)))) {
      return candidate;
    }
    counter++;
  }
  throw new AppError('Unable to generate a unique copy name.', 409);
}

async function buildTreeNode(absPath, relPath, statsCollector) {
  const stat = await fs.lstat(absPath);
  const name = relPath === '' ? 'Root' : path.basename(absPath);

  if (stat.isDirectory()) {
    if (relPath !== '') statsCollector.totalDirectories += 1;
    const entries = await fs.readdir(absPath, { withFileTypes: true });
    const children = [];

    for (const entry of entries) {
      if (entry.name === '.gitkeep') continue;
      const childRel = relPath ? `${relPath}/${entry.name}` : entry.name;
      const childAbs = path.join(absPath, entry.name);
      children.push(await buildTreeNode(childAbs, childRel, statsCollector));
    }

    children.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });

    return {
      name,
      path: relPath,
      type: 'directory',
      modifiedAt: stat.mtime.toISOString(),
      createdAt: stat.birthtime.toISOString(),
      children
    };
  }

  statsCollector.totalFiles += 1;
  statsCollector.totalSize += stat.size;
  const ext = path.extname(name).slice(1).toLowerCase();

  return {
    name,
    path: relPath,
    type: 'file',
    extension: ext,
    size: stat.size,
    modifiedAt: stat.mtime.toISOString(),
    createdAt: stat.birthtime.toISOString()
  };
}

async function ensureWorkspaceInitialized() {
  const exists = await pathExists(WORKSPACE_ROOT);
  if (exists) return;

  await fs.mkdir(WORKSPACE_ROOT, { recursive: true });

  const seedDirs = [
    'Documents/College',
    'Documents/Personal',
    'Pictures/Vacation',
    'Downloads'
  ];
  for (const dir of seedDirs) {
    await fs.mkdir(path.join(WORKSPACE_ROOT, ...dir.split('/')), { recursive: true });
  }

  const seedFiles = [
    {
      rel: 'Documents/College/Notes.txt',
      content: 'Operating Systems - Tree-Structured Directory Notes\n==================================================\n\n1. A tree is the most common directory structure.\n2. The tree has a root directory, and every file in the system has a unique path name.\n3. A directory contains a set of files or subdirectories.\n4. Efficient searching and grouping of files by category.\n'
    },
    {
      rel: 'Documents/College/Assignment.txt',
      content: 'OS Lab Assignment #4\n--------------------\nTopic: Implementation of Tree-Structured Directory System\nStatus: In Progress\nTasks:\n- Create, rename, and delete directories\n- Copy and move files across directories\n- Transfer file content (Replace / Append)\n'
    },
    {
      rel: 'Documents/Personal/Diary.txt',
      content: 'December 22\n-----------\nTested the new directory structure simulation today.\nEverything persists directly to the server workspace.\n'
    },
    {
      rel: 'Pictures/Vacation/Itinerary.txt',
      content: 'Mountain Trip Checklist:\n- Camera & Tripod\n- Trail Map\n- Backup Battery\n'
    },
    {
      rel: 'Downloads/Report.txt',
      content: 'System Status Report\n--------------------\nStorage Engine: Node.js fs/promises\nWorkspace Isolation: Active\nHierarchy Integrity: Verified\n'
    }
  ];

  for (const file of seedFiles) {
    await fs.writeFile(path.join(WORKSPACE_ROOT, ...file.rel.split('/')), file.content, 'utf8');
  }
}

const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

// 1. Get full directory tree
app.get('/api/tree', asyncHandler(async (req, res) => {
  await assertDirectory(WORKSPACE_ROOT, 'Root directory');
  const stats = { totalDirectories: 0, totalFiles: 0, totalSize: 0 };
  const tree = await buildTreeNode(WORKSPACE_ROOT, '', stats);
  res.json({ success: true, data: { tree, stats } });
}));

// 2. List directory contents
app.get('/api/directory', asyncHandler(async (req, res) => {
  const { normalized, absPath } = resolveSafePath(req.query.path || '');
  const dirStat = await assertDirectory(absPath);
  const entries = await fs.readdir(absPath, { withFileTypes: true });
  const items = [];

  for (const entry of entries) {
    if (entry.name === '.gitkeep') continue;
    const itemAbs = path.join(absPath, entry.name);
    const itemRel = normalized ? `${normalized}/${entry.name}` : entry.name;
    const stat = await fs.lstat(itemAbs);

    if (stat.isDirectory()) {
      const subEntries = await fs.readdir(itemAbs);
      const visibleCount = subEntries.filter((n) => n !== '.gitkeep').length;
      items.push({
        name: entry.name,
        path: itemRel,
        type: 'directory',
        itemCount: visibleCount,
        size: 0,
        modifiedAt: stat.mtime.toISOString(),
        createdAt: stat.birthtime.toISOString()
      });
    } else if (stat.isFile()) {
      items.push({
        name: entry.name,
        path: itemRel,
        type: 'file',
        extension: path.extname(entry.name).slice(1).toLowerCase(),
        size: stat.size,
        modifiedAt: stat.mtime.toISOString(),
        createdAt: stat.birthtime.toISOString()
      });
    }
  }

  items.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });

  res.json({
    success: true,
    data: {
      path: normalized,
      name: normalized === '' ? 'Root' : path.basename(absPath),
      modifiedAt: dirStat.mtime.toISOString(),
      items
    }
  });
}));

// 3. Create directory / subdirectory
app.post('/api/directory', asyncHandler(async (req, res) => {
  const { parentPath = '', name } = req.body || {};
  const validName = validateItemName(name, false);
  const { normalized: parentNorm, absPath: parentAbs } = resolveSafePath(parentPath);
  await assertDirectory(parentAbs, 'Parent directory');

  const targetAbs = path.join(parentAbs, validName);
  if (await pathExists(targetAbs)) {
    throw new AppError(`Directory "${validName}" already exists in this location.`, 409);
  }

  await fs.mkdir(targetAbs);
  const stat = await fs.lstat(targetAbs);
  const targetRel = parentNorm ? `${parentNorm}/${validName}` : validName;

  res.status(201).json({
    success: true,
    data: {
      name: validName,
      path: targetRel,
      type: 'directory',
      itemCount: 0,
      modifiedAt: stat.mtime.toISOString(),
      createdAt: stat.birthtime.toISOString()
    }
  });
}));

// 4. Rename directory
app.patch('/api/directory/rename', asyncHandler(async (req, res) => {
  const { path: targetPath, newName } = req.body || {};
  const { normalized, absPath } = resolveSafePath(targetPath);
  if (!normalized) {
    throw new AppError('Cannot rename the root directory.', 403);
  }
  await assertDirectory(absPath);

  const validName = validateItemName(newName, false);
  const parentNorm = normalized.includes('/') ? normalized.slice(0, normalized.lastIndexOf('/')) : '';
  const parentAbs = path.dirname(absPath);
  const destAbs = path.join(parentAbs, validName);

  if (absPath.toLowerCase() !== destAbs.toLowerCase() && (await pathExists(destAbs))) {
    throw new AppError(`An item named "${validName}" already exists in this directory.`, 409);
  }

  await fs.rename(absPath, destAbs);
  const newRel = parentNorm ? `${parentNorm}/${validName}` : validName;

  res.json({
    success: true,
    data: { oldPath: normalized, newPath: newRel, name: validName }
  });
}));

// 5. Delete directory (recursive)
app.delete('/api/directory', asyncHandler(async (req, res) => {
  const targetPath = (req.body && req.body.path) ?? req.query.path;
  const { normalized, absPath } = resolveSafePath(targetPath);
  if (!normalized) {
    throw new AppError('Cannot delete the root directory.', 403);
  }
  await assertDirectory(absPath);

  await fs.rm(absPath, { recursive: true, force: false });
  res.json({ success: true, data: { deletedPath: normalized } });
}));

// 6. Create file
app.post('/api/file', asyncHandler(async (req, res) => {
  const { parentPath = '', name, content = '' } = req.body || {};
  const validName = validateItemName(name, true);
  const { normalized: parentNorm, absPath: parentAbs } = resolveSafePath(parentPath);
  await assertDirectory(parentAbs, 'Parent directory');

  const targetAbs = path.join(parentAbs, validName);
  if (await pathExists(targetAbs)) {
    throw new AppError(`File "${validName}" already exists in this directory.`, 409);
  }

  const textContent = typeof content === 'string' ? content : '';
  await fs.writeFile(targetAbs, textContent, { encoding: 'utf8', flag: 'wx' });
  const stat = await fs.lstat(targetAbs);
  const targetRel = parentNorm ? `${parentNorm}/${validName}` : validName;

  res.status(201).json({
    success: true,
    data: {
      name: validName,
      path: targetRel,
      type: 'file',
      extension: path.extname(validName).slice(1).toLowerCase(),
      size: stat.size,
      modifiedAt: stat.mtime.toISOString(),
      createdAt: stat.birthtime.toISOString()
    }
  });
}));

// 7. Read file content
app.get('/api/file', asyncHandler(async (req, res) => {
  const { normalized, absPath } = resolveSafePath(req.query.path || '');
  if (!normalized) {
    throw new AppError('Root is a directory, not a file.', 400);
  }
  const stat = await assertFile(absPath);
  const content = await fs.readFile(absPath, 'utf8');

  res.json({
    success: true,
    data: {
      name: path.basename(absPath),
      path: normalized,
      extension: path.extname(absPath).slice(1).toLowerCase(),
      size: stat.size,
      modifiedAt: stat.mtime.toISOString(),
      createdAt: stat.birthtime.toISOString(),
      content
    }
  });
}));

// 8. Edit / Save file content
app.put('/api/file', asyncHandler(async (req, res) => {
  const { path: targetPath, content } = req.body || {};
  const { normalized, absPath } = resolveSafePath(targetPath);
  if (!normalized) {
    throw new AppError('Cannot write content to the root directory.', 400);
  }
  await assertFile(absPath);

  if (typeof content !== 'string') {
    throw new AppError('File content must be a string.', 400);
  }

  await fs.writeFile(absPath, content, 'utf8');
  const stat = await fs.lstat(absPath);

  res.json({
    success: true,
    data: {
      path: normalized,
      size: stat.size,
      modifiedAt: stat.mtime.toISOString()
    }
  });
}));

// 9. Rename file
app.patch('/api/file/rename', asyncHandler(async (req, res) => {
  const { path: targetPath, newName } = req.body || {};
  const { normalized, absPath } = resolveSafePath(targetPath);
  if (!normalized) {
    throw new AppError('Cannot rename the root directory.', 403);
  }
  await assertFile(absPath);

  const validName = validateItemName(newName, true);
  const parentNorm = normalized.includes('/') ? normalized.slice(0, normalized.lastIndexOf('/')) : '';
  const parentAbs = path.dirname(absPath);
  const destAbs = path.join(parentAbs, validName);

  if (absPath.toLowerCase() !== destAbs.toLowerCase() && (await pathExists(destAbs))) {
    throw new AppError(`An item named "${validName}" already exists in this directory.`, 409);
  }

  await fs.rename(absPath, destAbs);
  const newRel = parentNorm ? `${parentNorm}/${validName}` : validName;

  res.json({
    success: true,
    data: { oldPath: normalized, newPath: newRel, name: validName }
  });
}));

// 10. Delete file
app.delete('/api/file', asyncHandler(async (req, res) => {
  const targetPath = (req.body && req.body.path) ?? req.query.path;
  const { normalized, absPath } = resolveSafePath(targetPath);
  if (!normalized) {
    throw new AppError('Cannot delete the root directory.', 403);
  }
  await assertFile(absPath);

  await fs.unlink(absPath);
  res.json({ success: true, data: { deletedPath: normalized } });
}));

// 11. Copy file
app.post('/api/file/copy', asyncHandler(async (req, res) => {
  const { sourcePath, destinationDir = '' } = req.body || {};
  const { normalized: srcNorm, absPath: srcAbs } = resolveSafePath(sourcePath);
  if (!srcNorm) {
    throw new AppError('Source must be a file.', 400);
  }
  await assertFile(srcAbs, 'Source file');

  const { normalized: destDirNorm, absPath: destDirAbs } = resolveSafePath(destinationDir);
  await assertDirectory(destDirAbs, 'Destination directory');

  const originalName = path.basename(srcAbs);
  const finalName = await getUniqueCopyName(destDirAbs, originalName, false);
  const destAbs = path.join(destDirAbs, finalName);

  await fs.copyFile(srcAbs, destAbs);
  const destRel = destDirNorm ? `${destDirNorm}/${finalName}` : finalName;

  res.status(201).json({
    success: true,
    data: {
      sourcePath: srcNorm,
      destinationPath: destRel,
      name: finalName,
      renamed: finalName !== originalName
    }
  });
}));

// 12. Move file
app.post('/api/file/move', asyncHandler(async (req, res) => {
  const { sourcePath, destinationDir = '' } = req.body || {};
  const { normalized: srcNorm, absPath: srcAbs } = resolveSafePath(sourcePath);
  if (!srcNorm) {
    throw new AppError('Source must be a file.', 400);
  }
  await assertFile(srcAbs, 'Source file');

  const { normalized: destDirNorm, absPath: destDirAbs } = resolveSafePath(destinationDir);
  await assertDirectory(destDirAbs, 'Destination directory');

  const srcParentNorm = srcNorm.includes('/') ? srcNorm.slice(0, srcNorm.lastIndexOf('/')) : '';
  if (srcParentNorm === destDirNorm) {
    throw new AppError('File is already in the selected destination directory.', 400);
  }

  const fileName = path.basename(srcAbs);
  const destAbs = path.join(destDirAbs, fileName);
  if (await pathExists(destAbs)) {
    throw new AppError(`A file or folder named "${fileName}" already exists in the destination.`, 409);
  }

  await fs.rename(srcAbs, destAbs);
  const destRel = destDirNorm ? `${destDirNorm}/${fileName}` : fileName;

  res.json({
    success: true,
    data: {
      sourcePath: srcNorm,
      destinationPath: destRel,
      name: fileName
    }
  });
}));

// 13. Copy directory (recursive)
app.post('/api/directory/copy', asyncHandler(async (req, res) => {
  const { sourcePath, destinationDir = '' } = req.body || {};
  const { normalized: srcNorm, absPath: srcAbs } = resolveSafePath(sourcePath);
  if (!srcNorm) {
    throw new AppError('Cannot copy the root directory.', 403);
  }
  await assertDirectory(srcAbs, 'Source directory');

  const { normalized: destDirNorm, absPath: destDirAbs } = resolveSafePath(destinationDir);
  await assertDirectory(destDirAbs, 'Destination directory');

  if (destDirNorm === srcNorm || destDirNorm.startsWith(`${srcNorm}/`)) {
    throw new AppError('Cannot copy a directory into itself or one of its subdirectories.', 400);
  }

  const originalName = path.basename(srcAbs);
  const finalName = await getUniqueCopyName(destDirAbs, originalName, true);
  const destAbs = path.join(destDirAbs, finalName);

  await fs.cp(srcAbs, destAbs, { recursive: true, errorOnExist: true });
  const destRel = destDirNorm ? `${destDirNorm}/${finalName}` : finalName;

  res.status(201).json({
    success: true,
    data: {
      sourcePath: srcNorm,
      destinationPath: destRel,
      name: finalName,
      renamed: finalName !== originalName
    }
  });
}));

// 14. Move directory
app.post('/api/directory/move', asyncHandler(async (req, res) => {
  const { sourcePath, destinationDir = '' } = req.body || {};
  const { normalized: srcNorm, absPath: srcAbs } = resolveSafePath(sourcePath);
  if (!srcNorm) {
    throw new AppError('Cannot move the root directory.', 403);
  }
  await assertDirectory(srcAbs, 'Source directory');

  const { normalized: destDirNorm, absPath: destDirAbs } = resolveSafePath(destinationDir);
  await assertDirectory(destDirAbs, 'Destination directory');

  if (destDirNorm === srcNorm || destDirNorm.startsWith(`${srcNorm}/`)) {
    throw new AppError('Cannot move a directory into itself or one of its descendants.', 400);
  }

  const srcParentNorm = srcNorm.includes('/') ? srcNorm.slice(0, srcNorm.lastIndexOf('/')) : '';
  if (srcParentNorm === destDirNorm) {
    throw new AppError('Directory is already in the selected destination.', 400);
  }

  const dirName = path.basename(srcAbs);
  const destAbs = path.join(destDirAbs, dirName);
  if (await pathExists(destAbs)) {
    throw new AppError(`An item named "${dirName}" already exists in the destination directory.`, 409);
  }

  await fs.rename(srcAbs, destAbs);
  const destRel = destDirNorm ? `${destDirNorm}/${dirName}` : dirName;

  res.json({
    success: true,
    data: {
      sourcePath: srcNorm,
      destinationPath: destRel,
      name: dirName
    }
  });
}));

// 15. Transfer file content (replace / append)
app.post('/api/file/transfer', asyncHandler(async (req, res) => {
  const { sourcePath, destinationPath, mode = 'replace' } = req.body || {};
  if (mode !== 'replace' && mode !== 'append') {
    throw new AppError('Transfer mode must be either "replace" or "append".', 400);
  }

  const { normalized: srcNorm, absPath: srcAbs } = resolveSafePath(sourcePath);
  const { normalized: destNorm, absPath: destAbs } = resolveSafePath(destinationPath);

  if (!srcNorm || !destNorm) {
    throw new AppError('Both source and destination must be valid files.', 400);
  }
  if (srcNorm === destNorm) {
    throw new AppError('Source and destination files cannot be the same.', 400);
  }

  await assertFile(srcAbs, 'Source file');
  await assertFile(destAbs, 'Destination file');

  const sourceContent = await fs.readFile(srcAbs, 'utf8');
  let finalContent;

  if (mode === 'replace') {
    finalContent = sourceContent;
  } else {
    const existingContent = await fs.readFile(destAbs, 'utf8');
    if (existingContent.length > 0 && !existingContent.endsWith('\n') && sourceContent.length > 0) {
      finalContent = `${existingContent}\n${sourceContent}`;
    } else {
      finalContent = `${existingContent}${sourceContent}`;
    }
  }

  await fs.writeFile(destAbs, finalContent, 'utf8');
  const stat = await fs.lstat(destAbs);

  res.json({
    success: true,
    data: {
      sourcePath: srcNorm,
      destinationPath: destNorm,
      mode,
      size: stat.size,
      modifiedAt: stat.mtime.toISOString()
    }
  });
}));

// Global error handler
app.use((err, req, res, next) => {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({ success: false, error: err.message });
  }
  if (err.code === 'EACCES' || err.code === 'EPERM') {
    return res.status(403).json({ success: false, error: 'Permission denied by the filesystem.' });
  }
  if (err.code === 'ENOENT') {
    return res.status(404).json({ success: false, error: 'Requested file or directory not found.' });
  }
  console.error('Unhandled server error:', err);
  return res.status(500).json({ success: false, error: 'Internal storage operation failed.' });
});

async function startServer() {
  await ensureWorkspaceInitialized();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Directory Structure Simulation running on port ${PORT}`);
    console.log(`Workspace storage root: ${WORKSPACE_ROOT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
