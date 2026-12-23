(() => {
  'use strict';

  const state = {
    tree: null,
    stats: { totalDirectories: 0, totalFiles: 0, totalSize: 0 },
    currentPath: '',
    currentDirMeta: null,
    currentItems: [],
    selectedPath: null,
    expandedPaths: new Set(['']),
    viewMode: localStorage.getItem('dss_view_mode') || 'grid',
    theme: localStorage.getItem('dss_theme') || 'dark',
    searchQuery: '',
    pendingRequests: 0,
    justHighlightedPath: null,
    dirEntering: false,
    editor: {
      open: false,
      path: '',
      name: '',
      originalContent: '',
      isDirty: false
    }
  };

  // DOM References
  const el = {
    sidebar: document.getElementById('sidebar'),
    sidebarBackdrop: document.getElementById('sidebar-backdrop'),
    btnToggleSidebar: document.getElementById('btn-toggle-sidebar'),
    treeContainer: document.getElementById('directory-tree'),
    statDirs: document.getElementById('stat-dirs'),
    statFiles: document.getElementById('stat-files'),
    statSize: document.getElementById('stat-size'),
    breadcrumbs: document.getElementById('breadcrumbs'),
    currentDirTitle: document.getElementById('current-dir-title'),
    currentDirCount: document.getElementById('current-dir-count'),
    loadingIndicator: document.getElementById('loading-indicator'),
    explorerList: document.getElementById('explorer-list'),
    explorerDropzone: document.getElementById('explorer-dropzone'),
    emptyState: document.getElementById('empty-state'),
    searchInput: document.getElementById('search-input'),
    propertiesPanel: document.getElementById('properties-panel'),
    propertiesBody: document.getElementById('properties-body'),
    btnToggleProperties: document.getElementById('btn-toggle-properties'),
    btnCloseProperties: document.getElementById('btn-close-properties'),
    btnViewGrid: document.getElementById('btn-view-grid'),
    btnViewList: document.getElementById('btn-view-list'),
    btnThemeToggle: document.getElementById('btn-theme-toggle'),
    themeIconSun: document.getElementById('theme-icon-sun'),
    themeIconMoon: document.getElementById('theme-icon-moon'),
    btnExpandAll: document.getElementById('btn-expand-all'),
    btnCollapseAll: document.getElementById('btn-collapse-all'),
    btnRefresh: document.getElementById('btn-refresh'),
    btnNewDir: document.getElementById('btn-new-dir'),
    btnNewFile: document.getElementById('btn-new-file'),
    btnEmptyDir: document.getElementById('btn-empty-dir'),
    btnEmptyFile: document.getElementById('btn-empty-file'),
    btnOpen: document.getElementById('btn-open'),
    btnRename: document.getElementById('btn-rename'),
    btnCopy: document.getElementById('btn-copy'),
    btnMove: document.getElementById('btn-move'),
    btnDelete: document.getElementById('btn-delete'),
    btnHeaderTransfer: document.getElementById('btn-header-transfer'),
    contextMenu: document.getElementById('context-menu'),
    editorOverlay: document.getElementById('editor-overlay'),
    editorFilename: document.getElementById('editor-filename'),
    editorFilepath: document.getElementById('editor-filepath'),
    editorStatusBadge: document.getElementById('editor-status-badge'),
    editorTextarea: document.getElementById('editor-textarea'),
    editorMetrics: document.getElementById('editor-metrics'),
    btnEditorSave: document.getElementById('btn-editor-save'),
    btnEditorCancel: document.getElementById('btn-editor-cancel'),
    modalOverlay: document.getElementById('modal-overlay'),
    modalTitle: document.getElementById('modal-title'),
    modalBody: document.getElementById('modal-body'),
    modalFooter: document.getElementById('modal-footer'),
    btnModalClose: document.getElementById('btn-modal-close'),
    toastContainer: document.getElementById('toast-container')
  };

  // Icons
  const ICONS = {
    folder: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>`,
    folderSm: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>`,
    file: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>`,
    chevron: `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>`
  };

  // Utilities
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBytes(bytes) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(i === 0 ? 0 : 1))} ${sizes[i]}`;
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function displayPath(relPath) {
    return relPath ? `Root/${relPath}` : 'Root';
  }

  function getParentPath(relPath) {
    if (!relPath || !relPath.includes('/')) return '';
    return relPath.slice(0, relPath.lastIndexOf('/'));
  }

  function setLoading(active) {
    state.pendingRequests += active ? 1 : -1;
    if (state.pendingRequests < 0) state.pendingRequests = 0;
    el.loadingIndicator.classList.toggle('hidden', state.pendingRequests === 0);
  }

  async function api(url, options = {}) {
    setLoading(true);
    try {
      const config = {
        headers: { 'Content-Type': 'application/json' },
        ...options
      };
      if (config.body && typeof config.body !== 'string') {
        config.body = JSON.stringify(config.body);
      }
      const res = await fetch(url, config);
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || !payload.success) {
        throw new Error(payload.error || `Request failed (${res.status})`);
      }
      return payload.data;
    } catch (err) {
      if (err.name === 'TypeError' && err.message.includes('fetch')) {
        throw new Error('Backend server is unavailable. Please ensure the server is running.');
      }
      throw err;
    } finally {
      setLoading(false);
    }
  }

  function showToast(message, type = 'success') {
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    const iconColor = type === 'success' ? 'var(--green-primary)' : 'var(--danger)';
    const iconSvg = type === 'success'
      ? `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="${iconColor}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`
      : `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="${iconColor}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`;

    toast.innerHTML = `${iconSvg}<span>${escapeHtml(message)}</span>`;
    el.toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('closing');
      setTimeout(() => toast.remove(), 180);
    }, 3600);
  }

  // Theme & View Mode
  function applyTheme(theme) {
    state.theme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('dss_theme', theme);
    el.themeIconSun.classList.toggle('hidden', theme === 'light');
    el.themeIconMoon.classList.toggle('hidden', theme === 'dark');
    document.querySelectorAll('.intro-sun').forEach((n) => n.classList.toggle('hidden', theme === 'light'));
    document.querySelectorAll('.intro-moon').forEach((n) => n.classList.toggle('hidden', theme === 'dark'));
  }

  function applyViewMode(mode) {
    state.viewMode = mode;
    localStorage.setItem('dss_view_mode', mode);
    el.btnViewGrid.classList.toggle('active', mode === 'grid');
    el.btnViewList.classList.toggle('active', mode === 'list');
    el.explorerList.className = mode === 'grid' ? 'explorer-grid' : 'explorer-list';
    renderDirectoryContents();
  }

  // Data Loading
  async function loadAll(targetPath = state.currentPath, selectAfter = null) {
    try {
      const [treeData, dirData] = await Promise.all([
        api('/api/tree'),
        api(`/api/directory?path=${encodeURIComponent(targetPath)}`)
      ]);

      state.tree = treeData.tree;
      state.stats = treeData.stats;
      state.currentPath = dirData.path;
      state.currentDirMeta = dirData;
      state.currentItems = dirData.items;

      if (selectAfter !== null) {
        state.selectedPath = selectAfter;
      } else if (state.selectedPath && !state.currentItems.some((i) => i.path === state.selectedPath)) {
        state.selectedPath = null;
      }

      // Ensure ancestors of currentPath are expanded
      if (state.currentPath) {
        const parts = state.currentPath.split('/');
        let acc = '';
        state.expandedPaths.add('');
        for (const p of parts) {
          acc = acc ? `${acc}/${p}` : p;
          state.expandedPaths.add(acc);
        }
      }

      renderAll();
    } catch (err) {
      if (targetPath !== '') {
        // Fallback to Root if current directory no longer exists
        await loadAll('', null);
      } else {
        showToast(err.message, 'error');
      }
    }
  }

  async function navigateTo(dirPath) {
    state.selectedPath = null;
    state.searchQuery = '';
    el.searchInput.value = '';
    state.dirEntering = true;
    await loadAll(dirPath, null);
    closeMobileSidebar();
  }

  // Rendering
  function renderAll() {
    renderTree();
    renderStats();
    renderBreadcrumbs();
    renderDirectoryContents();
    updateToolbarState();
    renderProperties();
  }

  function renderStats() {
    el.statDirs.textContent = state.stats.totalDirectories;
    el.statFiles.textContent = state.stats.totalFiles;
    el.statSize.textContent = formatBytes(state.stats.totalSize);
  }

  function renderTree() {
    if (!state.tree) return;
    el.treeContainer.innerHTML = '';
    el.treeContainer.appendChild(createTreeNodeElement(state.tree, 0));
  }

  function createTreeNodeElement(node, depth) {
    const wrapper = document.createElement('div');
    wrapper.className = 'tree-node-wrapper';

    const dirChildren = (node.children || []).filter((c) => c.type === 'directory');
    const hasSubdirs = dirChildren.length > 0;
    const isExpanded = state.expandedPaths.has(node.path);
    const isActive = state.currentPath === node.path;

    const row = document.createElement('div');
    row.className = `tree-row${isActive ? ' active' : ''}`;
    row.style.paddingLeft = `${8 + depth * 14}px`;
    row.setAttribute('role', 'treeitem');
    row.setAttribute('aria-expanded', hasSubdirs ? String(isExpanded) : 'false');

    const chevron = document.createElement('span');
    chevron.className = `tree-chevron${isExpanded ? ' expanded' : ''}${hasSubdirs ? '' : ' leaf'}`;
    chevron.innerHTML = ICONS.chevron;
    chevron.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!hasSubdirs) return;
      toggleExpand(node.path);
    });

    const icon = document.createElement('span');
    icon.className = 'tree-icon';
    icon.innerHTML = ICONS.folderSm;

    const label = document.createElement('span');
    label.className = 'tree-label';
    label.textContent = node.name;

    row.append(chevron, icon, label);

    row.addEventListener('click', () => {
      if (hasSubdirs && state.currentPath === node.path) {
        toggleExpand(node.path);
      } else {
        state.expandedPaths.add(node.path);
        navigateTo(node.path);
      }
    });

    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openContextMenu(e.clientX, e.clientY, {
        type: 'directory',
        name: node.name,
        path: node.path,
        fromTree: true
      });
    });

    wrapper.appendChild(row);

    if (hasSubdirs) {
      const childrenContainer = document.createElement('div');
      childrenContainer.className = `tree-children${isExpanded ? '' : ' collapsed'}`;
      const inner = document.createElement('div');
      inner.className = 'tree-children-inner';

      for (const child of dirChildren) {
        inner.appendChild(createTreeNodeElement(child, depth + 1));
      }
      childrenContainer.appendChild(inner);
      wrapper.appendChild(childrenContainer);
    }

    return wrapper;
  }

  function toggleExpand(dirPath) {
    if (state.expandedPaths.has(dirPath)) {
      state.expandedPaths.delete(dirPath);
    } else {
      state.expandedPaths.add(dirPath);
    }
    renderTree();
  }

  function collectAllDirPaths(node, acc = []) {
    if (node.type === 'directory') {
      acc.push(node.path);
      for (const child of node.children || []) {
        collectAllDirPaths(child, acc);
      }
    }
    return acc;
  }

  function collectAllFiles(node, acc = []) {
    if (node.type === 'file') {
      acc.push(node);
    } else if (node.children) {
      for (const child of node.children) {
        collectAllFiles(child, acc);
      }
    }
    return acc;
  }

  function renderBreadcrumbs() {
    el.breadcrumbs.innerHTML = '';
    const segments = state.currentPath ? state.currentPath.split('/') : [];

    const rootBtn = document.createElement('button');
    rootBtn.className = `crumb-btn${segments.length === 0 ? ' current' : ''}`;
    rootBtn.textContent = 'Root';
    rootBtn.addEventListener('click', () => navigateTo(''));
    el.breadcrumbs.appendChild(rootBtn);

    let acc = '';
    segments.forEach((seg, idx) => {
      const sep = document.createElement('span');
      sep.className = 'crumb-sep';
      sep.textContent = '/';
      el.breadcrumbs.appendChild(sep);

      acc = acc ? `${acc}/${seg}` : seg;
      const target = acc;
      const btn = document.createElement('button');
      btn.className = `crumb-btn${idx === segments.length - 1 ? ' current' : ''}`;
      btn.textContent = seg;
      btn.addEventListener('click', () => navigateTo(target));
      el.breadcrumbs.appendChild(btn);
    });

    el.currentDirTitle.textContent = state.currentDirMeta ? state.currentDirMeta.name : 'Root';
  }

  function getFilteredItems() {
    const q = state.searchQuery.trim().toLowerCase();
    if (!q) return state.currentItems;
    return state.currentItems.filter((item) => item.name.toLowerCase().includes(q));
  }

  function renderDirectoryContents() {
    const items = getFilteredItems();
    el.currentDirCount.textContent = `${items.length} ${items.length === 1 ? 'item' : 'items'}`;
    el.explorerList.innerHTML = '';

    if (items.length === 0) {
      el.emptyState.classList.remove('hidden');
      el.explorerList.classList.add('hidden');
      return;
    }

    el.emptyState.classList.add('hidden');
    el.explorerList.classList.remove('hidden');

    if (state.dirEntering) {
      el.explorerList.classList.remove('dir-entering');
      void el.explorerList.offsetWidth;
      el.explorerList.classList.add('dir-entering');
      state.dirEntering = false;
    }

    items.forEach((item, index) => {
      const isSelected = state.selectedPath === item.path;
      const isHighlighted = state.justHighlightedPath === item.path;
      const nodeEl = document.createElement('div');
      nodeEl.dataset.path = item.path;
      nodeEl.style.animationDelay = `${Math.min(index * 18, 180)}ms`;

      const iconClass = item.type === 'directory'
        ? 'item-icon-wrap is-dir'
        : `item-icon-wrap is-file ext-${escapeHtml(item.extension || 'txt')}`;
      const iconSvg = item.type === 'directory' ? ICONS.folder : ICONS.file;

      if (state.viewMode === 'grid') {
        nodeEl.className = `item-card${isSelected ? ' selected' : ''}${isHighlighted ? ' just-highlighted' : ''}`;
        const metaLeft = item.type === 'directory'
          ? `${item.itemCount} ${item.itemCount === 1 ? 'item' : 'items'}`
          : formatBytes(item.size);
        const metaRight = item.type === 'directory' ? 'DIR' : (item.extension || 'FILE').toUpperCase();

        nodeEl.innerHTML = `
          <div class="${iconClass}">${iconSvg}</div>
          <div class="item-info">
            <div class="item-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div>
            <div class="item-meta mono-text">
              <span>${escapeHtml(metaLeft)}</span>
              <span>${escapeHtml(metaRight)}</span>
            </div>
          </div>
        `;
      } else {
        nodeEl.className = `item-row${isSelected ? ' selected' : ''}${isHighlighted ? ' just-highlighted' : ''}`;
        const typeLabel = item.type === 'directory' ? 'Folder' : `${(item.extension || 'file').toUpperCase()} File`;
        const sizeLabel = item.type === 'directory' ? `${item.itemCount} items` : formatBytes(item.size);

        nodeEl.innerHTML = `
          <div class="${iconClass}">${iconSvg}</div>
          <div class="item-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div>
          <div class="list-col-type">${escapeHtml(typeLabel)}</div>
          <div class="list-col-size mono-text">${escapeHtml(sizeLabel)}</div>
          <div class="list-col-date mono-text">${escapeHtml(formatDate(item.modifiedAt))}</div>
        `;
      }

      nodeEl.addEventListener('click', (e) => {
        e.stopPropagation();
        selectItem(item.path);
      });

      nodeEl.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        openItem(item);
      });

      nodeEl.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        selectItem(item.path);
        openContextMenu(e.clientX, e.clientY, item);
      });

      el.explorerList.appendChild(nodeEl);
    });

    if (state.justHighlightedPath) {
      setTimeout(() => {
        state.justHighlightedPath = null;
      }, 1400);
    }
  }

  function getSelectedItem() {
    if (!state.selectedPath) return null;
    return state.currentItems.find((i) => i.path === state.selectedPath) || null;
  }

  function selectItem(itemPath) {
    state.selectedPath = itemPath;
    renderDirectoryContents();
    updateToolbarState();
    renderProperties();
  }

  function updateToolbarState() {
    const selected = getSelectedItem();
    const hasSel = Boolean(selected);
    el.btnOpen.disabled = !hasSel;
    el.btnRename.disabled = !hasSel;
    el.btnCopy.disabled = !hasSel;
    el.btnMove.disabled = !hasSel;
    el.btnDelete.disabled = !hasSel;
  }

  function renderProperties() {
    const selected = getSelectedItem();
    const target = selected || {
      name: state.currentDirMeta ? state.currentDirMeta.name : 'Root',
      path: state.currentPath,
      type: 'directory',
      itemCount: state.currentItems.length,
      modifiedAt: state.currentDirMeta ? state.currentDirMeta.modifiedAt : null,
      isCurrentDir: true
    };

    const isDir = target.type === 'directory';
    const typeLabel = isDir ? 'Directory' : `${(target.extension || 'txt').toUpperCase()} File`;
    const sizeText = isDir
      ? `${target.itemCount ?? 0} ${(target.itemCount ?? 0) === 1 ? 'item' : 'items'}`
      : formatBytes(target.size || 0);

    el.propertiesBody.innerHTML = `
      <div class="prop-hero">
        <div class="prop-hero-icon ${isDir ? 'is-dir' : 'is-file'}">
          ${isDir ? ICONS.folder : ICONS.file}
        </div>
        <h4 class="prop-name">${escapeHtml(target.name)}</h4>
        <span class="prop-type-badge">${escapeHtml(typeLabel)}</span>
      </div>
      <div class="prop-list">
        <div class="prop-row">
          <span class="prop-key">Location Path</span>
          <span class="prop-val mono-text">${escapeHtml(displayPath(target.path))}</span>
        </div>
        <div class="prop-row">
          <span class="prop-key">${isDir ? 'Contents' : 'File Size'}</span>
          <span class="prop-val mono-text">${escapeHtml(sizeText)}</span>
        </div>
        <div class="prop-row">
          <span class="prop-key">Last Modified</span>
          <span class="prop-val mono-text">${escapeHtml(formatDate(target.modifiedAt))}</span>
        </div>
        ${target.createdAt ? `
        <div class="prop-row">
          <span class="prop-key">Created</span>
          <span class="prop-val mono-text">${escapeHtml(formatDate(target.createdAt))}</span>
        </div>` : ''}
      </div>
      ${!target.isCurrentDir ? `
      <div class="prop-actions">
        <button id="prop-btn-open" class="btn btn-secondary btn-sm">${isDir ? 'Open' : 'Edit'}</button>
        <button id="prop-btn-rename" class="btn btn-secondary btn-sm">Rename</button>
        <button id="prop-btn-copy" class="btn btn-secondary btn-sm">Copy</button>
        <button id="prop-btn-move" class="btn btn-secondary btn-sm">Move</button>
        ${!isDir ? `<button id="prop-btn-transfer" class="btn btn-secondary btn-sm">Transfer</button>` : ''}
        <button id="prop-btn-delete" class="btn btn-danger-hover btn-secondary btn-sm">Delete</button>
      </div>` : ''}
    `;

    if (!target.isCurrentDir) {
      document.getElementById('prop-btn-open')?.addEventListener('click', () => openItem(target));
      document.getElementById('prop-btn-rename')?.addEventListener('click', () => openRenameModal(target));
      document.getElementById('prop-btn-copy')?.addEventListener('click', () => openCopyMoveModal(target, 'copy'));
      document.getElementById('prop-btn-move')?.addEventListener('click', () => openCopyMoveModal(target, 'move'));
      document.getElementById('prop-btn-transfer')?.addEventListener('click', () => openTransferModal(target.path));
      document.getElementById('prop-btn-delete')?.addEventListener('click', () => openDeleteModal(target));
    }
  }

  // Open Item (Navigate into Directory or Edit File)
  async function openItem(item) {
    if (item.type === 'directory') {
      state.expandedPaths.add(item.path);
      await navigateTo(item.path);
    } else {
      await openFileEditor(item.path);
    }
  }

  // File Editor
  async function openFileEditor(filePath) {
    try {
      const data = await api(`/api/file?path=${encodeURIComponent(filePath)}`);
      state.editor = {
        open: true,
        path: data.path,
        name: data.name,
        originalContent: data.content,
        isDirty: false
      };

      el.editorFilename.textContent = data.name;
      el.editorFilepath.textContent = displayPath(data.path);
      el.editorTextarea.value = data.content;
      updateEditorStatus();
      el.editorOverlay.classList.remove('hidden');
      el.editorTextarea.focus();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function updateEditorStatus() {
    const val = el.editorTextarea.value;
    state.editor.isDirty = val !== state.editor.originalContent;
    el.editorStatusBadge.textContent = state.editor.isDirty ? 'Unsaved' : 'Saved';
    el.editorStatusBadge.className = `status-badge ${state.editor.isDirty ? 'unsaved' : 'saved'}`;

    const lines = val.length === 0 ? 1 : val.split('\n').length;
    const bytes = new Blob([val]).size;
    el.editorMetrics.textContent = `${lines} ${lines === 1 ? 'line' : 'lines'} · ${val.length} chars · ${formatBytes(bytes)}`;
  }

  async function saveEditorFile() {
    if (!state.editor.open) return;
    try {
      await api('/api/file', {
        method: 'PUT',
        body: {
          path: state.editor.path,
          content: el.editorTextarea.value
        }
      });
      state.editor.originalContent = el.editorTextarea.value;
      updateEditorStatus();
      showToast(`Saved "${state.editor.name}" successfully.`);
      await loadAll(state.currentPath, state.selectedPath);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function closeFileEditor(force = false) {
    if (!state.editor.open) return;
    if (!force && state.editor.isDirty) {
      openConfirmModal({
        title: 'Unsaved Changes',
        message: `You have unsaved changes in "${state.editor.name}". Discard changes and close the editor?`,
        confirmText: 'Discard Changes',
        danger: true,
        onConfirm: () => {
          state.editor.open = false;
          el.editorOverlay.classList.add('closing');
          setTimeout(() => {
            el.editorOverlay.classList.remove('closing');
            el.editorOverlay.classList.add('hidden');
          }, 145);
        }
      });
      return;
    }
    state.editor.open = false;
    el.editorOverlay.classList.add('closing');
    setTimeout(() => {
      el.editorOverlay.classList.remove('closing');
      el.editorOverlay.classList.add('hidden');
    }, 145);
  }

  // Modal Framework
  function openModal({ title, bodyHtml, footerButtons = [], onMount }) {
    el.modalTitle.textContent = title;
    el.modalBody.innerHTML = bodyHtml;
    el.modalFooter.innerHTML = '';

    footerButtons.forEach((btnCfg) => {
      const btn = document.createElement('button');
      btn.className = btnCfg.className || 'btn btn-secondary';
      btn.textContent = btnCfg.text;
      if (btnCfg.id) btn.id = btnCfg.id;
      btn.addEventListener('click', () => btnCfg.onClick?.());
      el.modalFooter.appendChild(btn);
    });

    el.modalOverlay.classList.remove('hidden');
    onMount?.();
  }

  function closeModal() {
    if (el.modalOverlay.classList.contains('hidden')) return;
    el.modalOverlay.classList.add('closing');
    setTimeout(() => {
      el.modalOverlay.classList.remove('closing');
      el.modalOverlay.classList.add('hidden');
      el.modalBody.innerHTML = '';
      el.modalFooter.innerHTML = '';
    }, 145);
  }

  function openConfirmModal({ title, message, warningHtml = '', confirmText = 'Confirm', danger = false, onConfirm }) {
    openModal({
      title,
      bodyHtml: `
        <p style="margin:0;color:var(--text-secondary);">${escapeHtml(message)}</p>
        ${warningHtml}
      `,
      footerButtons: [
        { text: 'Cancel', className: 'btn btn-ghost', onClick: closeModal },
        {
          text: confirmText,
          className: `btn ${danger ? 'btn-danger' : 'btn-primary'}`,
          onClick: async () => {
            closeModal();
            await onConfirm();
          }
        }
      ]
    });
  }

  // 1 & 2. Create Directory / Subdirectory
  function openCreateDirectoryModal(parentPath = state.currentPath) {
    openModal({
      title: 'Create Directory',
      bodyHtml: `
        <div class="form-field">
          <label class="form-label">Parent Location</label>
          <div class="form-input mono-text" style="opacity:0.78;">${escapeHtml(displayPath(parentPath))}</div>
        </div>
        <div class="form-field">
          <label class="form-label" for="input-dir-name">Directory Name</label>
          <input id="input-dir-name" class="form-input" type="text" placeholder="e.g., Projects" autocomplete="off" />
          <span class="form-hint">Avoid special characters: &lt; &gt; : " / \\ | ? *</span>
        </div>
      `,
      footerButtons: [
        { text: 'Cancel', className: 'btn btn-ghost', onClick: closeModal },
        {
          text: 'Create Folder',
          className: 'btn btn-primary',
          onClick: () => submitCreateDirectory(parentPath)
        }
      ],
      onMount: () => {
        const input = document.getElementById('input-dir-name');
        input.focus();
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') submitCreateDirectory(parentPath);
        });
      }
    });
  }

  async function submitCreateDirectory(parentPath) {
    const input = document.getElementById('input-dir-name');
    const name = input.value.trim();
    if (!name) {
      showToast('Please enter a directory name.', 'error');
      input.focus();
      return;
    }
    try {
      const created = await api('/api/directory', {
        method: 'POST',
        body: { parentPath, name }
      });
      closeModal();
      state.expandedPaths.add(parentPath);
      state.justHighlightedPath = created.path;
      showToast(`Created directory "${created.name}".`);
      await loadAll(parentPath, created.path);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // 5. Create File
  function openCreateFileModal(parentPath = state.currentPath) {
    openModal({
      title: 'Create File',
      bodyHtml: `
        <div class="form-field">
          <label class="form-label">Parent Directory</label>
          <div class="form-input mono-text" style="opacity:0.78;">${escapeHtml(displayPath(parentPath))}</div>
        </div>
        <div class="form-field">
          <label class="form-label" for="input-file-name">File Name (with extension)</label>
          <input id="input-file-name" class="form-input" type="text" placeholder="e.g., Notes.txt" autocomplete="off" />
          <div class="ext-pills">
            <button type="button" class="ext-pill" data-ext=".txt">.txt</button>
            <button type="button" class="ext-pill" data-ext=".md">.md</button>
            <button type="button" class="ext-pill" data-ext=".json">.json</button>
            <button type="button" class="ext-pill" data-ext=".log">.log</button>
            <button type="button" class="ext-pill" data-ext=".csv">.csv</button>
          </div>
        </div>
        <div class="form-field">
          <label class="form-label" for="input-file-content">Initial Content (optional)</label>
          <textarea id="input-file-content" class="form-textarea mono-text" rows="4" placeholder="Write initial text content..."></textarea>
        </div>
      `,
      footerButtons: [
        { text: 'Cancel', className: 'btn btn-ghost', onClick: closeModal },
        {
          text: 'Create File',
          className: 'btn btn-primary',
          onClick: () => submitCreateFile(parentPath)
        }
      ],
      onMount: () => {
        const input = document.getElementById('input-file-name');
        input.focus();
        document.querySelectorAll('.ext-pill').forEach((pill) => {
          pill.addEventListener('click', () => {
            const ext = pill.dataset.ext;
            const current = input.value.trim();
            if (!current) {
              input.value = `untitled${ext}`;
            } else if (current.includes('.')) {
              input.value = current.slice(0, current.lastIndexOf('.')) + ext;
            } else {
              input.value = current + ext;
            }
            input.focus();
          });
        });
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') submitCreateFile(parentPath);
        });
      }
    });
  }

  async function submitCreateFile(parentPath) {
    const nameInput = document.getElementById('input-file-name');
    const contentInput = document.getElementById('input-file-content');
    const name = nameInput.value.trim();
    if (!name) {
      showToast('Please enter a file name with an extension.', 'error');
      nameInput.focus();
      return;
    }
    try {
      const created = await api('/api/file', {
        method: 'POST',
        body: { parentPath, name, content: contentInput.value }
      });
      closeModal();
      state.justHighlightedPath = created.path;
      showToast(`Created file "${created.name}".`);
      await loadAll(parentPath, created.path);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // 3 & 6. Rename Directory / File
  function openRenameModal(item) {
    if (!item || !item.path) {
      showToast('Cannot rename the root directory.', 'error');
      return;
    }
    const isDir = item.type === 'directory';
    openModal({
      title: `Rename ${isDir ? 'Directory' : 'File'}`,
      bodyHtml: `
        <div class="form-field">
          <label class="form-label" for="input-rename">New Name</label>
          <input id="input-rename" class="form-input" type="text" value="${escapeHtml(item.name)}" autocomplete="off" />
        </div>
      `,
      footerButtons: [
        { text: 'Cancel', className: 'btn btn-ghost', onClick: closeModal },
        {
          text: 'Rename',
          className: 'btn btn-primary',
          onClick: () => submitRename(item)
        }
      ],
      onMount: () => {
        const input = document.getElementById('input-rename');
        input.focus();
        const dotIdx = !isDir ? item.name.lastIndexOf('.') : -1;
        input.setSelectionRange(0, dotIdx > 0 ? dotIdx : item.name.length);
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') submitRename(item);
        });
      }
    });
  }

  async function submitRename(item) {
    const input = document.getElementById('input-rename');
    const newName = input.value.trim();
    if (!newName || newName === item.name) {
      closeModal();
      return;
    }
    const endpoint = item.type === 'directory' ? '/api/directory/rename' : '/api/file/rename';
    try {
      const result = await api(endpoint, {
        method: 'PATCH',
        body: { path: item.path, newName }
      });
      closeModal();

      // Update currentPath if the renamed directory is currentPath or an ancestor
      let nextCurrent = state.currentPath;
      if (item.type === 'directory') {
        if (state.currentPath === item.path) {
          nextCurrent = result.newPath;
        } else if (state.currentPath.startsWith(`${item.path}/`)) {
          nextCurrent = result.newPath + state.currentPath.slice(item.path.length);
        }
      }

      state.justHighlightedPath = getParentPath(result.newPath) === nextCurrent ? result.newPath : null;
      showToast(`Renamed to "${result.name}".`);
      await loadAll(nextCurrent, state.justHighlightedPath);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // 4 & 7. Delete Directory / File
  function openDeleteModal(item) {
    if (!item || !item.path) {
      showToast('Root directory is protected and cannot be deleted.', 'error');
      return;
    }
    const isDir = item.type === 'directory';
    openConfirmModal({
      title: `Delete ${isDir ? 'Directory' : 'File'}`,
      message: `Are you sure you want to permanently delete "${item.name}"?`,
      warningHtml: isDir
        ? `<div class="danger-banner">This will recursively delete the directory and all files and subdirectories inside it.</div>`
        : '',
      confirmText: `Delete ${isDir ? 'Directory' : 'File'}`,
      danger: true,
      onConfirm: async () => {
        const card = document.querySelector(`[data-path="${CSS.escape(item.path)}"]`);
        if (card) card.classList.add('deleting');

        const endpoint = isDir ? '/api/directory' : '/api/file';
        try {
          await api(endpoint, {
            method: 'DELETE',
            body: { path: item.path }
          });

          let nextCurrent = state.currentPath;
          if (isDir && (state.currentPath === item.path || state.currentPath.startsWith(`${item.path}/`))) {
            nextCurrent = getParentPath(item.path);
          }

          showToast(`Deleted "${item.name}".`);
          await loadAll(nextCurrent, null);
        } catch (err) {
          if (card) card.classList.remove('deleting');
          showToast(err.message, 'error');
        }
      }
    });
  }

  // 9, 10, 11, 12. Copy & Move (Files and Directories)
  function openCopyMoveModal(item, action) {
    if (!item || !item.path) {
      showToast(`Cannot ${action} the root directory.`, 'error');
      return;
    }
    const isDir = item.type === 'directory';
    const actionLabel = action === 'copy' ? 'Copy' : 'Move';
    const currentParent = getParentPath(item.path);
    let selectedDestDir = currentParent === '' ? '' : '';

    // Flatten directory tree for visual picker
    const dirOptions = [];
    function flattenDirs(node, depth) {
      if (node.type !== 'directory') return;
      const isSelfOrDescendant = isDir && (node.path === item.path || node.path.startsWith(`${item.path}/`));
      const isSameParentForMove = action === 'move' && node.path === currentParent;
      dirOptions.push({
        name: node.name,
        path: node.path,
        depth,
        disabled: isSelfOrDescendant || isSameParentForMove
      });
      for (const child of node.children || []) {
        flattenDirs(child, depth + 1);
      }
    }
    flattenDirs(state.tree, 0);

    const firstValid = dirOptions.find((d) => !d.disabled);
    selectedDestDir = firstValid ? firstValid.path : null;

    openModal({
      title: `${actionLabel} ${isDir ? 'Directory' : 'File'}`,
      bodyHtml: `
        <div class="form-field">
          <label class="form-label">Selected ${isDir ? 'Directory' : 'File'}</label>
          <div class="form-input mono-text" style="opacity:0.85;">${escapeHtml(displayPath(item.path))}</div>
        </div>
        <div class="form-field">
          <label class="form-label">Choose Destination Directory</label>
          <div id="modal-dir-picker" class="dir-picker"></div>
          <span class="form-hint">${action === 'copy' ? 'Naming conflicts are automatically resolved with a (copy) suffix.' : 'The item will be relocated to the chosen directory.'}</span>
        </div>
      `,
      footerButtons: [
        { text: 'Cancel', className: 'btn btn-ghost', onClick: closeModal },
        {
          id: 'btn-confirm-copymove',
          text: `${actionLabel} Here`,
          className: 'btn btn-primary',
          onClick: async () => {
            if (selectedDestDir === null) {
              showToast('Please select a valid destination directory.', 'error');
              return;
            }
            const endpoint = `/api/${isDir ? 'directory' : 'file'}/${action}`;
            try {
              const res = await api(endpoint, {
                method: 'POST',
                body: { sourcePath: item.path, destinationDir: selectedDestDir }
              });
              closeModal();
              state.expandedPaths.add(selectedDestDir);
              state.justHighlightedPath = res.destinationPath;
              const renamedNote = res.renamed ? ` (saved as "${res.name}")` : '';
              showToast(`${actionLabel === 'Copy' ? 'Copied' : 'Moved'} "${item.name}" to ${displayPath(selectedDestDir)}${renamedNote}.`);
              await loadAll(selectedDestDir, res.destinationPath);
            } catch (err) {
              showToast(err.message, 'error');
            }
          }
        }
      ],
      onMount: () => {
        const picker = document.getElementById('modal-dir-picker');
        function renderPicker() {
          picker.innerHTML = '';
          dirOptions.forEach((opt) => {
            const row = document.createElement('div');
            row.className = `picker-item${opt.disabled ? ' disabled' : ''}${selectedDestDir === opt.path ? ' selected' : ''}`;
            row.style.paddingLeft = `${8 + opt.depth * 16}px`;
            row.innerHTML = `${ICONS.folderSm}<span>${escapeHtml(opt.name)}</span>`;
            if (!opt.disabled) {
              row.addEventListener('click', () => {
                selectedDestDir = opt.path;
                renderPicker();
              });
            }
            picker.appendChild(row);
          });
        }
        renderPicker();
      }
    });
  }

  // 13. Transfer File Content (Replace / Append)
  function openTransferModal(preselectedSource = null) {
    const allFiles = state.tree ? collectAllFiles(state.tree) : [];
    if (allFiles.length < 2) {
      showToast('At least two files are needed in the workspace to transfer content.', 'error');
      return;
    }

    let mode = 'append';
    const defaultSrc = preselectedSource && allFiles.some((f) => f.path === preselectedSource)
      ? preselectedSource
      : allFiles[0].path;
    const defaultDest = (allFiles.find((f) => f.path !== defaultSrc) || allFiles[0]).path;

    const optionsHtml = allFiles
      .map((f) => `<option value="${escapeHtml(f.path)}">${escapeHtml(displayPath(f.path))} (${formatBytes(f.size)})</option>`)
      .join('');

    openModal({
      title: 'Transfer File Content',
      bodyHtml: `
        <div class="form-field">
          <label class="form-label" for="transfer-source">Source File (Read From)</label>
          <select id="transfer-source" class="form-select mono-text">${optionsHtml}</select>
        </div>
        <div class="form-field">
          <label class="form-label" for="transfer-dest">Destination File (Write To)</label>
          <select id="transfer-dest" class="form-select mono-text">${optionsHtml}</select>
        </div>
        <div class="form-field">
          <label class="form-label">Transfer Mode</label>
          <div class="mode-cards">
            <button type="button" id="mode-append" class="mode-card active">
              <div class="mode-card-title">Append</div>
              <div class="mode-card-desc">Add source content to the end of destination.</div>
            </button>
            <button type="button" id="mode-replace" class="mode-card">
              <div class="mode-card-title">Replace</div>
              <div class="mode-card-desc">Overwrite destination file's existing content.</div>
            </button>
          </div>
        </div>
        <div id="transfer-replace-warning" class="warning-banner hidden">
          Warning: Replace mode will overwrite all existing content in the destination file. Both files remain intact.
        </div>
      `,
      footerButtons: [
        { text: 'Cancel', className: 'btn btn-ghost', onClick: closeModal },
        {
          text: 'Transfer Content',
          className: 'btn btn-primary',
          onClick: async () => {
            const sourcePath = document.getElementById('transfer-source').value;
            const destinationPath = document.getElementById('transfer-dest').value;
            if (sourcePath === destinationPath) {
              showToast('Source and destination files must be different.', 'error');
              return;
            }

            const executeTransfer = async () => {
              try {
                await api('/api/file/transfer', {
                  method: 'POST',
                  body: { sourcePath, destinationPath, mode }
                });
                closeModal();
                showToast(`Content ${mode === 'append' ? 'appended to' : 'replaced in'} "${displayPath(destinationPath)}".`);
                await loadAll(state.currentPath, state.selectedPath);
              } catch (err) {
                showToast(err.message, 'error');
              }
            };

            if (mode === 'replace') {
              openConfirmModal({
                title: 'Confirm Content Replacement',
                message: `Are you sure you want to replace all existing content in "${displayPath(destinationPath)}" with content from "${displayPath(sourcePath)}"?`,
                warningHtml: `<div class="warning-banner">The destination file's previous content will be overwritten. Neither file will be deleted.</div>`,
                confirmText: 'Replace Content',
                danger: false,
                onConfirm: executeTransfer
              });
            } else {
              await executeTransfer();
            }
          }
        }
      ],
      onMount: () => {
        const srcEl = document.getElementById('transfer-source');
        const dstEl = document.getElementById('transfer-dest');
        const btnAppend = document.getElementById('mode-append');
        const btnReplace = document.getElementById('mode-replace');
        const warn = document.getElementById('transfer-replace-warning');

        srcEl.value = defaultSrc;
        dstEl.value = defaultDest;

        btnAppend.addEventListener('click', () => {
          mode = 'append';
          btnAppend.classList.add('active');
          btnReplace.classList.remove('active');
          warn.classList.add('hidden');
        });

        btnReplace.addEventListener('click', () => {
          mode = 'replace';
          btnReplace.classList.add('active');
          btnAppend.classList.remove('active');
          warn.classList.remove('hidden');
        });
      }
    });
  }

  // Context Menu
  function openContextMenu(x, y, item) {
    const menu = el.contextMenu;
    menu.innerHTML = '';

    const actions = [];
    if (!item) {
      actions.push(
        { label: 'New Folder', fn: () => openCreateDirectoryModal(state.currentPath) },
        { label: 'New File', fn: () => openCreateFileModal(state.currentPath) },
        { sep: true },
        { label: 'Transfer File Content...', fn: () => openTransferModal() },
        { label: 'Refresh Workspace', fn: () => loadAll(state.currentPath, state.selectedPath) }
      );
    } else if (item.type === 'directory') {
      const isRoot = item.path === '';
      actions.push(
        { label: 'Open Directory', fn: () => openItem(item) },
        { label: 'New Subfolder', fn: () => openCreateDirectoryModal(item.path) },
        { label: 'New File Inside', fn: () => openCreateFileModal(item.path) }
      );
      if (!isRoot) {
        actions.push(
          { sep: true },
          { label: 'Rename', fn: () => openRenameModal(item) },
          { label: 'Copy to...', fn: () => openCopyMoveModal(item, 'copy') },
          { label: 'Move to...', fn: () => openCopyMoveModal(item, 'move') },
          { sep: true },
          { label: 'Delete Directory', danger: true, fn: () => openDeleteModal(item) }
        );
      }
    } else {
      actions.push(
        { label: 'Open / Edit File', fn: () => openFileEditor(item.path) },
        { sep: true },
        { label: 'Rename', fn: () => openRenameModal(item) },
        { label: 'Copy to...', fn: () => openCopyMoveModal(item, 'copy') },
        { label: 'Move to...', fn: () => openCopyMoveModal(item, 'move') },
        { label: 'Transfer Content...', fn: () => openTransferModal(item.path) },
        { sep: true },
        { label: 'Delete File', danger: true, fn: () => openDeleteModal(item) }
      );
    }

    actions.forEach((act) => {
      if (act.sep) {
        const sep = document.createElement('div');
        sep.className = 'ctx-sep';
        menu.appendChild(sep);
        return;
      }
      const btn = document.createElement('button');
      btn.className = `ctx-item${act.danger ? ' danger' : ''}`;
      btn.textContent = act.label;
      btn.addEventListener('click', () => {
        closeContextMenu();
        act.fn();
      });
      menu.appendChild(btn);
    });

    menu.classList.remove('hidden');
    const rect = menu.getBoundingClientRect();
    const posX = Math.min(x, window.innerWidth - rect.width - 12);
    const posY = Math.min(y, window.innerHeight - rect.height - 12);
    menu.style.left = `${Math.max(8, posX)}px`;
    menu.style.top = `${Math.max(8, posY)}px`;
  }

  function closeContextMenu() {
    el.contextMenu.classList.add('hidden');
  }

  // Mobile Sidebar
  function openMobileSidebar() {
    el.sidebar.classList.add('open');
    el.sidebarBackdrop.classList.remove('hidden');
  }

  function closeMobileSidebar() {
    el.sidebar.classList.remove('open');
    el.sidebarBackdrop.classList.add('hidden');
  }

  // Event Listeners
  function bindEvents() {
    el.btnToggleSidebar.addEventListener('click', () => {
      if (el.sidebar.classList.contains('open')) closeMobileSidebar();
      else openMobileSidebar();
    });
    el.sidebarBackdrop.addEventListener('click', closeMobileSidebar);

    el.btnThemeToggle.addEventListener('click', () => {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
    });

    el.btnViewGrid.addEventListener('click', () => applyViewMode('grid'));
    el.btnViewList.addEventListener('click', () => applyViewMode('list'));

    el.btnToggleProperties.addEventListener('click', () => {
      el.propertiesPanel.classList.toggle('collapsed');
    });
    el.btnCloseProperties.addEventListener('click', () => {
      el.propertiesPanel.classList.add('collapsed');
    });

    el.btnExpandAll.addEventListener('click', () => {
      if (!state.tree) return;
      state.expandedPaths = new Set(collectAllDirPaths(state.tree));
      renderTree();
    });

    el.btnCollapseAll.addEventListener('click', () => {
      state.expandedPaths = new Set(['']);
      renderTree();
    });

    el.btnRefresh.addEventListener('click', () => loadAll(state.currentPath, state.selectedPath));

    el.searchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      renderDirectoryContents();
    });

    el.explorerDropzone.addEventListener('click', () => {
      if (state.selectedPath !== null) {
        selectItem(null);
      }
    });

    el.explorerDropzone.addEventListener('contextmenu', (e) => {
      if (e.target === el.explorerDropzone || e.target === el.explorerList) {
        e.preventDefault();
        openContextMenu(e.clientX, e.clientY, null);
      }
    });

    // Toolbar Actions
    el.btnNewDir.addEventListener('click', () => openCreateDirectoryModal(state.currentPath));
    el.btnEmptyDir.addEventListener('click', () => openCreateDirectoryModal(state.currentPath));
    el.btnNewFile.addEventListener('click', () => openCreateFileModal(state.currentPath));
    el.btnEmptyFile.addEventListener('click', () => openCreateFileModal(state.currentPath));
    el.btnHeaderTransfer.addEventListener('click', () => {
      const sel = getSelectedItem();
      openTransferModal(sel && sel.type === 'file' ? sel.path : null);
    });

    el.btnOpen.addEventListener('click', () => {
      const sel = getSelectedItem();
      if (sel) openItem(sel);
    });
    el.btnRename.addEventListener('click', () => {
      const sel = getSelectedItem();
      if (sel) openRenameModal(sel);
    });
    el.btnCopy.addEventListener('click', () => {
      const sel = getSelectedItem();
      if (sel) openCopyMoveModal(sel, 'copy');
    });
    el.btnMove.addEventListener('click', () => {
      const sel = getSelectedItem();
      if (sel) openCopyMoveModal(sel, 'move');
    });
    el.btnDelete.addEventListener('click', () => {
      const sel = getSelectedItem();
      if (sel) openDeleteModal(sel);
    });

    // Editor Events
    el.editorTextarea.addEventListener('input', updateEditorStatus);
    el.editorTextarea.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const start = el.editorTextarea.selectionStart;
        const end = el.editorTextarea.selectionEnd;
        el.editorTextarea.value =
          el.editorTextarea.value.substring(0, start) + '  ' + el.editorTextarea.value.substring(end);
        el.editorTextarea.selectionStart = el.editorTextarea.selectionEnd = start + 2;
        updateEditorStatus();
      }
    });
    el.btnEditorSave.addEventListener('click', saveEditorFile);
    el.btnEditorCancel.addEventListener('click', () => closeFileEditor(false));

    // Modal Close
    el.btnModalClose.addEventListener('click', closeModal);
    el.modalOverlay.addEventListener('click', (e) => {
      if (e.target === el.modalOverlay) closeModal();
    });

    // Global Click / Keyboard
    document.addEventListener('click', (e) => {
      if (!el.contextMenu.contains(e.target)) {
        closeContextMenu();
      }
    });

    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (state.editor.open) {
          e.preventDefault();
          saveEditorFile();
        }
        return;
      }

      if (e.key === 'Escape') {
        closeContextMenu();
        if (!el.modalOverlay.classList.contains('hidden')) {
          closeModal();
        } else if (state.editor.open) {
          closeFileEditor(false);
        }
        return;
      }

      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;
      if (!el.modalOverlay.classList.contains('hidden') || state.editor.open) return;

      const sel = getSelectedItem();
      if (!sel) return;

      if (e.key === 'F2') {
        e.preventDefault();
        openRenameModal(sel);
      } else if (e.key === 'Delete') {
        e.preventDefault();
        openDeleteModal(sel);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        openItem(sel);
      }
    });
  }

  // Button Click Ripple Effect
  function initButtonRipples() {
    document.addEventListener('pointerdown', (e) => {
      const btn = e.target.closest('.btn');
      if (!btn || btn.disabled) return;
      const rect = btn.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height);
      const ripple = document.createElement('span');
      ripple.className = 'btn-ripple';
      ripple.style.width = `${size}px`;
      ripple.style.height = `${size}px`;
      ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
      ripple.style.top = `${e.clientY - rect.top - size / 2}px`;
      btn.appendChild(ripple);
      setTimeout(() => ripple.remove(), 480);
    });
  }

  // Ambient Animated Background Engine (Flowing Dot Matrix + Subtle Blurred Code + Cursor Glow)
  function initAmbientBackground() {
    const canvas = document.getElementById('ambient-canvas');
    const glow = document.getElementById('ambient-glow');
    if (!canvas) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motionQuery.matches) return;

    // Cursor-responsive ambient radial glow
    if (glow) {
      let glowScheduled = false;
      let mx = 50;
      let my = 40;
      window.addEventListener('pointermove', (e) => {
        mx = (e.clientX / window.innerWidth) * 100;
        my = (e.clientY / window.innerHeight) * 100;
        if (!glowScheduled) {
          glowScheduled = true;
          requestAnimationFrame(() => {
            glow.style.setProperty('--mx', `${mx.toFixed(2)}%`);
            glow.style.setProperty('--my', `${my.toFixed(2)}%`);
            glowScheduled = false;
          });
        }
      }, { passive: true });
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dots = [];
    let glyphs = [];
    let rafId = null;
    const GLYPH_CHARS = ['0', '1', 'A', 'F', '7', 'E', 'C', '9', '/', ':'];

    function setupParticles() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const isMobile = width < 768;
      const dotCount = isMobile ? 34 : 68;
      const glyphCount = isMobile ? 10 : 20;

      dots = Array.from({ length: dotCount }, (_, i) => ({
        baseX: Math.random() * width,
        baseY: Math.random() * height,
        radius: 1.1 + Math.random() * 1.4,
        phase: Math.random() * Math.PI * 2,
        speed: 0.28 + Math.random() * 0.45,
        ampX: 14 + Math.random() * 24,
        ampY: 10 + Math.random() * 20,
        isAccent: i % 5 === 0,
        alpha: 0.14 + Math.random() * 0.22
      }));

      glyphs = Array.from({ length: glyphCount }, (_, i) => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vy: 8 + Math.random() * 12,
        char: GLYPH_CHARS[i % GLYPH_CHARS.length],
        size: 11 + Math.floor(Math.random() * 4),
        isAccent: i % 4 === 0,
        alpha: 0.045 + Math.random() * 0.055
      }));
    }

    let lastTime = performance.now();

    function renderFrame(now) {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      const t = now * 0.001;
      const isLight = state.theme === 'light';

      ctx.clearRect(0, 0, width, height);

      // 1. Subtle blurred matrix code glyphs
      ctx.save();
      ctx.filter = 'blur(1.4px)';
      ctx.textBaseline = 'top';
      for (const g of glyphs) {
        g.y += g.vy * dt;
        if (g.y > height + 20) {
          g.y = -20;
          g.x = Math.random() * width;
        }
        ctx.font = `500 ${g.size}px "JetBrains Mono", monospace`;
        if (g.isAccent) {
          ctx.fillStyle = isLight ? `rgba(92, 143, 17, ${g.alpha * 1.2})` : `rgba(183, 243, 74, ${g.alpha})`;
        } else {
          ctx.fillStyle = isLight ? `rgba(67, 72, 63, ${g.alpha})` : `rgba(180, 186, 173, ${g.alpha})`;
        }
        ctx.fillText(g.char, g.x, g.y);
      }
      ctx.restore();

      // 2. Flowing dot matrix
      for (const d of dots) {
        const x = d.baseX + Math.sin(t * d.speed + d.phase) * d.ampX;
        const y = d.baseY + Math.cos(t * d.speed * 0.85 + d.phase) * d.ampY;
        const pulse = 0.72 + 0.28 * Math.sin(t * 1.2 + d.phase);
        const a = d.alpha * pulse;

        ctx.beginPath();
        ctx.arc(x, y, d.radius, 0, Math.PI * 2);
        if (d.isAccent) {
          ctx.fillStyle = isLight ? `rgba(92, 143, 17, ${a * 1.35})` : `rgba(183, 243, 74, ${a * 1.3})`;
        } else {
          ctx.fillStyle = isLight ? `rgba(112, 118, 107, ${a})` : `rgba(180, 186, 173, ${a})`;
        }
        ctx.fill();
      }

      rafId = requestAnimationFrame(renderFrame);
    }

    function startLoop() {
      if (rafId === null && !document.hidden) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(renderFrame);
      }
    }

    function stopLoop() {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    setupParticles();
    startLoop();

    let resizeTimer;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        setupParticles();
        if (window.innerWidth <= 1080) {
          el.propertiesPanel.classList.add('collapsed');
        }
      }, 150);
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopLoop();
      else startLoop();
    });
  }

  // Introduction Experience Controller
  function initIntroductionExperience() {
    const introEl = document.getElementById('intro-experience');
    const appRoot = document.getElementById('app-root');
    const treeDiagram = document.getElementById('intro-tree-diagram');
    const btnReplayTree = document.getElementById('btn-replay-tree');
    const btnIntroTheme = document.getElementById('btn-intro-theme');
    const btnBackIntro = document.getElementById('btn-back-intro');

    if (!introEl || !appRoot) return;

    function launchWorkspace() {
      if (introEl.classList.contains('leaving') || introEl.classList.contains('hidden')) return;
      introEl.classList.add('leaving');
      setTimeout(() => {
        introEl.classList.add('hidden');
        introEl.classList.remove('leaving');
        document.body.classList.remove('intro-active');
        appRoot.classList.remove('workspace-hidden');
        appRoot.classList.add('workspace-entering');
        window.scrollTo(0, 0);
        setTimeout(() => appRoot.classList.remove('workspace-entering'), 500);
      }, 380);
    }

    function returnToIntro() {
      appRoot.classList.add('workspace-hidden');
      document.body.classList.add('intro-active');
      introEl.classList.remove('hidden');
      window.scrollTo({ top: 0, behavior: 'auto' });
    }

    ['btn-nav-launch', 'btn-hero-explore', 'btn-final-launch'].forEach((id) => {
      document.getElementById(id)?.addEventListener('click', launchWorkspace);
    });

    btnBackIntro?.addEventListener('click', returnToIntro);
    btnIntroTheme?.addEventListener('click', () => {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
    });

    // Interactive tree preview branch toggles
    document.querySelectorAll('.itree-dir-toggle').forEach((toggle) => {
      const handleToggle = () => {
        const targetId = toggle.dataset.branch;
        const subbranch = targetId ? document.getElementById(targetId) : null;
        if (!subbranch) return;
        const isExpanded = toggle.getAttribute('aria-expanded') === 'true';
        toggle.setAttribute('aria-expanded', String(!isExpanded));
        subbranch.classList.toggle('collapsed', isExpanded);
      };
      toggle.addEventListener('click', handleToggle);
      toggle.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleToggle();
        }
      });
    });

    function triggerTreeAnimation() {
      if (!treeDiagram) return;
      treeDiagram.classList.remove('animate-tree');
      void treeDiagram.offsetWidth;
      treeDiagram.classList.add('animate-tree');
    }

    btnReplayTree?.addEventListener('click', triggerTreeAnimation);

    // Scroll Reveal Observer
    const revealEls = document.querySelectorAll('[data-reveal]');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion || !('IntersectionObserver' in window)) {
      revealEls.forEach((node) => node.classList.add('in-view'));
      triggerTreeAnimation();
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('in-view');
        if (treeDiagram && entry.target.contains(treeDiagram)) {
          triggerTreeAnimation();
        }
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.14 });

    revealEls.forEach((node) => observer.observe(node));
  }

  // Initialize
  if (window.innerWidth <= 1080) {
    el.propertiesPanel.classList.add('collapsed');
  }
  applyTheme(state.theme);
  applyViewMode(state.viewMode);
  bindEvents();
  initButtonRipples();
  initAmbientBackground();
  initIntroductionExperience();
  loadAll('');
})();
