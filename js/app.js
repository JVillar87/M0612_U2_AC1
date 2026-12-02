// Estat centralitzat de la interfície
const state = {
  mode: 'select', // 'select' | 'draw'
  selectedItem: null,
  isDraggingItem: false,
  dragOffset: { x: 0, y: 0 },
  isDrawing: false,
  drawStart: { x: 0, y: 0 },
  cursorCoords: { x: 0, y: 0 },
  zoom: 1,
  topZIndex: 10
};

// Referències al DOM
const boardViewport = document.querySelector('.board-viewport');
const board = document.getElementById('planogram-board');
const canvas = document.getElementById('zones-canvas');
const ctx = canvas.getContext('2d');
const statusBar = document.getElementById('status-bar');
const contextMenu = document.getElementById('context-menu');

const btnSelect = document.getElementById('btn-mode-select');
const btnDraw = document.getElementById('btn-mode-draw');
const btnClear = document.getElementById('btn-clear-canvas');
const btnSave = document.getElementById('btn-save');
const btnExport = document.getElementById('btn-export');
const catalogItemMime = 'application/x-planogram-item';
const maxImageSize = 10 * 1024 * 1024;
const supportedImageTypes = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/bmp'
]);

// Ajust inicial de resolució del canvas
function resizeCanvas() {
  canvas.width = board.clientWidth;
  canvas.height = board.clientHeight;
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// --- PAS 1: Coordenades relatives (ajustades al zoom) i monitoratge ---
/* function getBoardCoords(e) {
  const rect = board.getBoundingClientRect();
  const zoom = Number.isFinite(state.zoom) && state.zoom > 0 ? state.zoom : 1;
  return {
    x: Math.round((e.clientX - rect.left) / zoom),
    y: Math.round((e.clientY - rect.top) / zoom)
  };
} */

// TODO: Actualitzar state.cursorCoords en moure el punter pel tauler
function getBoardCoords(e) {
  const rect = board.getBoundingClientRect();
  const zoom = Number.isFinite(state.zoom) && state.zoom > 0 ? state.zoom : 1;
  return {
    x: Math.round((e.clientX - rect.left) / zoom),
    y: Math.round((e.clientY - rect.top) / zoom)
  }

};

// --- PAS 2: Drag & Drop des del catàleg ---
function createPlacedItem(data, x, y) {
  if (!data || typeof data.name !== 'string' || !data.name.trim()) return null;

  const item = document.createElement('div');
  item.className = 'placed-item';
  item.dataset.type = typeof data.type === 'string' ? data.type : 'Producte';
  item.textContent = data.name.trim();
  item.style.backgroundColor =
    typeof data.color === 'string' && /^#[\da-f]{6}$/i.test(data.color)
      ? data.color
      : '#475569';
  item.style.left = `${Math.max(0, Math.min(x - 55, board.clientWidth - 110))}px`;
  item.style.top = `${Math.max(0, Math.min(y - 30, board.clientHeight - 60))}px`;
  item.style.zIndex = String(++state.topZIndex);

  if (typeof data.imageUrl === 'string') {
    try {
      const imageUrl = new URL(data.imageUrl);
      if (imageUrl.protocol === 'blob:' && imageUrl.origin === window.location.origin) {
        item.style.backgroundImage = `url("${imageUrl.href}")`;
        item.setAttribute('aria-label', `Imatge: ${data.name}`);
      }
    } catch {
      // Ignore invalid image URLs from drag data.
    }
  }

  board.appendChild(item);
  return item;
}

document.querySelectorAll('.catalog-item').forEach((catalogItem) => {
  catalogItem.addEventListener('dragstart', (e) => {
    const data = {
      name: catalogItem.textContent.trim(),
      type: catalogItem.dataset.type || 'Producte',
      color: catalogItem.dataset.color || '#475569'
    };
    e.dataTransfer.setData(catalogItemMime, JSON.stringify(data));
    e.dataTransfer.effectAllowed = 'copy';
    catalogItem.classList.add('dragging');
  });

  catalogItem.addEventListener('dragend', () => {
    catalogItem.classList.remove('dragging');
  });
});

function canDropOnBoard(dataTransfer) {
  return dataTransfer && Array.from(dataTransfer.types).some(
    (type) => type === catalogItemMime || type === 'Files'
  );
}

let dragDepth = 0;
board.addEventListener('dragenter', (e) => {
  if (!canDropOnBoard(e.dataTransfer)) return;
  e.preventDefault();
  dragDepth += 1;
  board.classList.add('drag-over');
});

board.addEventListener('dragover', (e) => {
  if (!canDropOnBoard(e.dataTransfer)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
});

board.addEventListener('dragleave', (e) => {
  if (!canDropOnBoard(e.dataTransfer)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) board.classList.remove('drag-over');
});

board.addEventListener('drop', (e) => {
  if (!canDropOnBoard(e.dataTransfer)) return;
  e.preventDefault();
  dragDepth = 0;
  board.classList.remove('drag-over');

  const { x, y } = getBoardCoords(e);
  const files = Array.from(e.dataTransfer.files || []);
  if (files.length > 0) {
    let imported = 0;
    for (const [index, file] of files.entries()) {
      if (!supportedImageTypes.has(file.type) || file.size > maxImageSize) continue;

      const imageUrl = URL.createObjectURL(file);
      const item = createPlacedItem({
        name: file.name,
        type: 'Imatge',
        color: '#475569',
        imageUrl
      }, x + index * 18, y + index * 18);
      if (item) imported += 1;
      else URL.revokeObjectURL(imageUrl);
    }

    statusBar.textContent = imported > 0
      ? `S'han importat ${imported} imatge(s). Només s'admeten PNG, JPEG, GIF, WebP o BMP de fins a 10 MB.`
      : 'No s’ha importat cap fitxer. Arrossega una imatge PNG, JPEG, GIF, WebP o BMP de fins a 10 MB.';
    return;
  }

  try {
    const data = JSON.parse(e.dataTransfer.getData(catalogItemMime));
    if (!createPlacedItem(data, x, y)) {
      statusBar.textContent = 'No s’ha pogut col·locar el producte.';
    } else {
      statusBar.textContent = `S'ha col·locat ${data.name}.`;
    }
  } catch {
    statusBar.textContent = 'No s’ha pogut llegir el producte arrossegat.';
  }
});

// --- PAS 3: Selecció i moviment lliure (Pointer Events) ---
function pointerEvents() {
  board.addEventListener('pointerdown', (e) => {
    if (state.mode !== 'select') return;

    const item = e.target.closest('.placed-item');
    if (!item || !board.contains(item)) {
      state.selectedItem?.classList.remove('selected');
      state.selectedItem = null;
      state.isDraggingItem = false;
      return;
    }

    state.selectedItem?.classList.remove('selected');
    state.selectedItem = item;
    item.classList.add('selected');

    const coords = getBoardCoords(e);
    state.dragOffset = {
      x: coords.x - item.offsetLeft,
      y: coords.y - item.offsetTop
    };
    state.isDraggingItem = true;
    board.setPointerCapture(e.pointerId);
  });

  board.addEventListener('pointermove', (e) => {
    state.cursorCoords = getBoardCoords(e);
    if (state.mode !== 'select' || !state.isDraggingItem || !state.selectedItem) return;

    const item = state.selectedItem;
    const maxX = Math.max(0, board.clientWidth - item.offsetWidth);
    const maxY = Math.max(0, board.clientHeight - item.offsetHeight);
    item.style.left = `${Math.max(0, Math.min(state.cursorCoords.x - state.dragOffset.x, maxX))}px`;
    item.style.top = `${Math.max(0, Math.min(state.cursorCoords.y - state.dragOffset.y, maxY))}px`;
  });

  const stopDragging = (e) => {
    state.isDraggingItem = false;
    if (board.hasPointerCapture(e.pointerId)) {
      board.releasePointerCapture(e.pointerId);
    }
  };
  board.addEventListener('pointerup', stopDragging);
  board.addEventListener('pointercancel', stopDragging);
}
pointerEvents();


// --- PAS 4: Control per teclat (Keyboard Events) ---
// TODO: Moure amb fletxes (+ Shift per salts de 10px) i esborrar amb Delete/Backspace


// --- PAS 5: Dibuix en Canvas i requestAnimationFrame ---
// TODO: Canvi de modes, dibuix de rectangles amb previsualització, etiquetatge i bucle rAF

// --- PAS 6: ResizeObserver (facings) i WheelEvent (Zoom) ---
// TODO: Observar amplada de .placed-item i implementar Ctrl + Roda del ratolí

// --- PAS 7: Menú contextual personalitzat (contextmenu) ---
// TODO: Mostrar #context-menu amb clic dret i implementar duplicar, portar al davant i eliminar

// --- PAS 8: Importació d'imatges locals (dataTransfer.files + ObjectURL) ---
// Les imatges locals es gestionen al mateix esdeveniment drop del tauler.

// --- PAS 9: Persistència (localStorage), beforeunload i Exportació PNG ---
// TODO: Avís de sortida, desar/carregar estat i exportar composició a PNG